using System.Text.Json;
using TeeNova.AiOrderImports.Recognition;
using Volo.Abp;

namespace TeeNova.Tests.Reception;

public class ReceptionRecognitionTests
{
    private const string Reply = """
        {"customer":"Catherina","phone":"0210000000","pickupDate":"2026-11-27","instructions":"",
         "layout":{"title":"社团队服工作单","groups":[{"heading":"活动 T 恤","presentation":"matrix","notes":"正反面印花",
         "rows":[{"colour":"白色","size":"M","quantity":8},{"colour":"黑色","size":"M","quantity":null}]}]}}
        """;

    [Fact]
    public void OpenAi_schema_requires_size_colour_and_quantity_and_includes_the_local_receipt_date()
    {
        var schema = OpenAiStrictSchema.Sanitize(ReceptionRecognition.Schema);
        var row = schema["properties"]!["layout"]!["properties"]!["groups"]!["items"]!["properties"]!["rows"]!["items"]!;
        Assert.Equal(new[] { "colour", "size", "quantity", "comments" }, row["required"]!.AsArray().Select(x => x!.GetValue<string>()));
        Assert.False(row["additionalProperties"]!.GetValue<bool>());
        Assert.Contains("2026-11-23", ReceptionRecognition.Prompt(new DateTime(2026, 11, 22, 15, 0, 0, DateTimeKind.Utc)));
    }

    [Fact]
    public void Groups_roster_entries_by_colour_and_size_without_losing_numbers_or_counting_them_as_quantities()
    {
        string[] sizes = ["3XL","XL","4XL","2XL","3XL","2XL","2XL","XL","2XL","4XL","2XL",
            "3XL","2XL","XL","XL","2XL","XL","XL","XL","3XL","2xl"];
        string[] names = ["SJ FISO","FARANI","JUKS SENEFILI","ANDREW","FAGAVILI","ALEX","AMITUANA'I FAASA'O",
            "SONNY","SAVELIO","PAULO ETEUATI","MALOAUTASI","PETER","CHRISTIAN SUAMASI","MARK","TERRY",
            "DAVE","MIKAELE","BEN","JAMES","MOKE","（姓名未提供）"];
        var roster = sizes.Select((size, i) => new { colour = "Forest Green", size, quantity = 1, comments = $"{i:D2} {names[i]}" });
        var json = System.Text.Json.Nodes.JsonNode.Parse(Reply)!;
        json["layout"]!["groups"]![0]!["rows"] = JsonSerializer.SerializeToNode(roster);
        var result = ReceptionRecognition.Validate(json.ToJsonString(), 24000);
        using var doc = JsonDocument.Parse(result.CanonicalJson);
        var rows = doc.RootElement.GetProperty("layout").GetProperty("groups")[0].GetProperty("rows").EnumerateArray()
            .ToDictionary(r => r.GetProperty("size").GetString()!);
        Assert.Equal(4, rows.Count);
        Assert.Equal(new[] {"XL","2XL","3XL","4XL"}, rows.Keys);
        Assert.Equal(new[] {7, 8, 4, 2}, new[] {"XL","2XL","3XL","4XL"}.Select(s => rows[s].GetProperty("quantity").GetInt32()));
        foreach (var size in rows.Keys)
            Assert.Equal(string.Join(", ", roster.Where(r => r.size.Equals(size, StringComparison.OrdinalIgnoreCase)).Select(r => r.comments)),
                rows[size].GetProperty("comments").GetString());
    }

    [Fact]
    public void Comments_do_not_merge_other_colours_or_resolve_uncertain_counts()
    {
        var json = System.Text.Json.Nodes.JsonNode.Parse(Reply)!;
        json["layout"]!["groups"]![0]!["rows"] = System.Text.Json.Nodes.JsonNode.Parse("""
            [{"colour":"Green","size":"XL","quantity":1,"comments":"00 A"},
             {"colour":"Black","size":"XL","quantity":1,"comments":"01 B"},
             {"colour":"Green","size":"XL","quantity":null,"comments":"02 C"}]
            """);
        var result = ReceptionRecognition.Validate(json.ToJsonString(), 24000);
        var rows = JsonSerializer.Deserialize<ReceptionDraft>(result.CanonicalJson, JsonSerializerOptions.Web)!.Layout.Groups[0].Rows;
        Assert.Equal(3, rows.Length);
        Assert.Null(rows[2].Quantity);
        Assert.Equal("02 C", rows[2].Comments);
    }

    [Fact]
    public void Keeps_conditional_unit_prices_even_without_an_order_total_or_garments()
    {
        const string prices = "单面 $20/件\n双面 $25/件\n50 件以上双面 $22/件";
        var json = JsonSerializer.Serialize(new { customer = "", phone = "", pickupDate = (string?)null,
            instructions = "", layout = new { title = "报价", groups = Array.Empty<object>(), unitPrices = prices } });
        using var doc = JsonDocument.Parse(ReceptionRecognition.Validate(json, 24000).CanonicalJson);
        Assert.Equal(prices, doc.RootElement.GetProperty("layout").GetProperty("unitPrices").GetString());
        Assert.Equal(JsonValueKind.Null, doc.RootElement.GetProperty("totalPrice").ValueKind);
        foreach (var schema in new[] { ReceptionRecognition.Schema, ReceptionRecognition.BatchSchema })
        {
            var layout = OpenAiStrictSchema.Sanitize(schema)["properties"]!["layout"]!;
            Assert.Contains("unitPrices", layout["required"]!.AsArray().Select(x => x!.GetValue<string>()));
        }
    }

    [Fact]
    public void Stores_model_layout_and_preserves_unknown_quantity()
    {
        var result = ReceptionRecognition.Validate(Reply, 24000);
        using var doc = JsonDocument.Parse(result.CanonicalJson);
        var group = doc.RootElement.GetProperty("layout").GetProperty("groups")[0];
        Assert.Equal("matrix", group.GetProperty("presentation").GetString());
        Assert.Equal(JsonValueKind.Null, group.GetProperty("rows")[1].GetProperty("quantity").ValueKind);
        Assert.Equal("0210000000", doc.RootElement.GetProperty("phone").GetString());
    }

    [Theory]
    [InlineData("183.45", "0", true)]
    [InlineData("null", "null", true)]
    [InlineData("-1", "0", false)]
    [InlineData("3.333", "1", false)]
    public void Reads_only_cent_precision_amounts(string total, string deposit, bool valid)
    {
        var json = Reply.Replace("\"customer\":", $"\"totalPrice\":{total},\"deposit\":{deposit},\"customer\":");
        if (!valid) { Assert.Throws<BusinessException>(() => ReceptionRecognition.Validate(json, 24000)); return; }
        using var doc = JsonDocument.Parse(ReceptionRecognition.Validate(json, 24000).CanonicalJson);
        Assert.Equal(total, doc.RootElement.GetProperty("totalPrice").GetRawText());
        Assert.Equal(deposit, doc.RootElement.GetProperty("deposit").GetRawText());
    }

    [Theory]
    [InlineData("\"matrix\"", "\"html\"")]
    [InlineData("\"quantity\":8", "\"quantity\":-4")]
    [InlineData("\"quantity\":8", "\"qty\":8")]
    public void Malformed_tables_trigger_the_existing_repair_path(string original, string replacement) =>
        Assert.Throws<BusinessException>(() => ReceptionRecognition.Validate(Reply.Replace(original, replacement), 24000));

    [Fact]
    public void Reads_distinct_payment_marks_without_populating_unwritten_amounts()
    {
        const string payments = """[{"amount":30.50,"method":"EFTPOS"},{"amount":20,"method":"Cash"},{"amount":15,"method":"Transfer"}]""";
        var json = Reply.Replace("\"customer\":", $"\"payments\":{payments},\"customer\":");
        using var doc = JsonDocument.Parse(ReceptionRecognition.Validate(json, 24000).CanonicalJson);
        Assert.Equal(payments, doc.RootElement.GetProperty("payments").GetRawText());
        Assert.Equal(JsonValueKind.Null, doc.RootElement.GetProperty("totalPrice").ValueKind);
        Assert.Equal(JsonValueKind.Null, doc.RootElement.GetProperty("deposit").ValueKind);
        foreach (var version in new[] { ReceptionRecognition.PromptVersion, ReceptionRecognition.BatchPromptVersion })
        {
            var prompt = ReceptionRecognition.Prompt(DateTime.UtcNow, version);
            Assert.Contains("Ⓔ as EFTPOS, Ⓒ as Cash and Ⓣ as Transfer", prompt);
            Assert.Contains("Plain letters", prompt);
        }
    }

    [Theory]
    [InlineData("""{"amount":10,"method":"E"}""")]
    [InlineData("""{"amount":-5,"method":"Cash"}""")]
    [InlineData("""{"amount":1.234,"method":"Transfer"}""")]
    [InlineData("""{"method":"EFTPOS"}""")]
    [InlineData("""{"amount":50}""")]
    public void Rejects_invalid_or_incomplete_payments(string payment)
    {
        var json = Reply.Replace("\"customer\":", $"\"payments\":[{payment}],\"customer\":");
        Assert.Throws<BusinessException>(() => ReceptionRecognition.Validate(json, 24000));
    }

    [Fact]
    public void Pricing_inputs_survive_validation_without_becoming_an_agreed_total()
    {
        var reply = Reply.Replace("\"rows\":", """
            "pricingKind":"hoodie","prints":[{"area":"FRONT_CENTER","size":"A4"}],"rows":
            """);
        using var doc = JsonDocument.Parse(ReceptionRecognition.Validate(reply, 24000).CanonicalJson);
        var group = doc.RootElement.GetProperty("layout").GetProperty("groups")[0];
        Assert.Equal("hoodie", group.GetProperty("pricingKind").GetString());
        Assert.Equal("A4", group.GetProperty("prints")[0].GetProperty("size").GetString());
        Assert.Equal(JsonValueKind.Null, doc.RootElement.GetProperty("totalPrice").ValueKind);
    }
}
