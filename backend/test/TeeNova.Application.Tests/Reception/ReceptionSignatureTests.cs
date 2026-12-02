using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using TeeNova.Reception;
using ArchiveFixture = TeeNova.Tests.Reception.ReceptionSheetPdfArchiveTests.ArchiveFixture;

namespace TeeNova.Tests.Reception;

public class ReceptionSignatureTests
{
    private static readonly object[] Ink = [new { erase = false, points = new[] { new { x = 0, y = 0 }, new { x = 900, y = 220 } } }];
    private static readonly object[] DifferentInk = [new { erase = false, points = new[] { new { x = 300, y = 80 } } }];

    private static object Change(object[] strokes, string? version = null, Guid? requestId = null) =>
        new { strokes, version, requestId = requestId ?? Guid.NewGuid() };

    private static async Task<JsonElement> Read(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    [Fact]
    public async Task Independent_signatures_survive_sheet_edits_and_do_not_change_the_sheet_version()
    {
        await using var fixture = await ArchiveFixture.Create();
        var sheet = await fixture.Save("Counter order", null);
        var design = fixture.SheetRoute + "/signatures/design";
        var pickup = fixture.SheetRoute + "/signatures/pickup";
        var initial = await Read(await fixture.Client.GetAsync(design));
        Assert.Equal(JsonValueKind.Null, initial.GetProperty("version").ValueKind);
        Assert.Empty(initial.GetProperty("strokes").EnumerateArray());
        var first = await Read(await fixture.Client.PutAsJsonAsync(design, Change(Ink)));
        var second = await Read(await fixture.Client.PutAsJsonAsync(pickup, Change(DifferentInk)));
        var updatedSheet = await fixture.Save("Corrected customer", null, sheet.Version);
        Assert.Equal("Corrected customer", updatedSheet.Customer);
        Assert.Equal(JsonSerializer.Serialize(Ink), (await Read(await fixture.Client.GetAsync(design))).GetProperty("strokes").GetRawText());
        var cleared = await Read(await fixture.Client.PutAsJsonAsync(design, Change([], first.GetProperty("version").GetString())));
        Assert.Empty(cleared.GetProperty("strokes").EnumerateArray());
        Assert.NotEqual(first.GetProperty("version").GetString(), cleared.GetProperty("version").GetString());
        Assert.Equal(second.GetRawText(), (await Read(await fixture.Client.GetAsync(pickup))).GetRawText());
        Assert.Equal(updatedSheet.Version, (await fixture.Client.GetFromJsonAsync<ReceptionSheetsController.SheetDto>(fixture.SheetRoute))!.Version);
        Assert.Equal(HttpStatusCode.NoContent, (await fixture.Client.DeleteAsync(fixture.SheetRoute + "?version=" + updatedSheet.Version)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await fixture.Client.GetAsync(pickup)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await fixture.Client.PutAsJsonAsync(design, Change(Ink))).StatusCode);
    }

    [Fact]
    public async Task Competing_writes_have_one_winner_and_an_exact_retry_cannot_overwrite_a_later_save()
    {
        await using var fixture = await ArchiveFixture.Create();
        await fixture.Save("Counter order", null);
        var route = fixture.SheetRoute + "/signatures/design";
        var ids = new[] { Guid.NewGuid(), Guid.NewGuid() };
        var changes = new[] { Change(Ink, requestId: ids[0]), Change(DifferentInk, requestId: ids[1]) };
        var responses = await Task.WhenAll(changes.Select(input => fixture.Client.PutAsJsonAsync(route, input)));
        Assert.Single(responses, r => r.StatusCode == HttpStatusCode.Conflict);
        var winner = Assert.Single(responses, r => r.StatusCode == HttpStatusCode.OK);
        var index = Array.IndexOf(responses, winner);
        var saved = await Read(winner);
        var retry = await Read(await fixture.Client.PutAsJsonAsync(route, changes[index]));
        Assert.Equal(saved.GetRawText(), retry.GetRawText());
        Assert.Equal(HttpStatusCode.Conflict, (await fixture.Client.PutAsJsonAsync(route, Change([], requestId: ids[index]))).StatusCode);
        var cleared = await Read(await fixture.Client.PutAsJsonAsync(route, Change([], saved.GetProperty("version").GetString())));
        Assert.Equal(HttpStatusCode.Conflict, (await fixture.Client.PutAsJsonAsync(route, changes[index])).StatusCode);
        Assert.Equal(cleared.GetRawText(), (await Read(await fixture.Client.GetAsync(route))).GetRawText());
    }

    [Fact]
    public async Task Only_admins_can_read_or_write_a_known_kind_on_an_existing_sheet()
    {
        await using var fixture = await ArchiveFixture.Create();
        var route = fixture.SheetRoute + "/signatures/design";
        Assert.Equal(HttpStatusCode.NotFound, (await fixture.Client.GetAsync(route)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await fixture.Client.PutAsJsonAsync(route, Change(Ink))).StatusCode);
        await fixture.Save("Counter order", null);
        var unknown = fixture.SheetRoute + "/signatures/other";
        Assert.Equal(HttpStatusCode.NotFound, (await fixture.Client.GetAsync(unknown)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await fixture.Client.PutAsJsonAsync(unknown, Change(Ink))).StatusCode);
        fixture.Client.DefaultRequestHeaders.Remove("X-Test-User");
        Assert.Equal(HttpStatusCode.Unauthorized, (await fixture.Client.GetAsync(route)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await fixture.Client.PutAsJsonAsync(route, Change(Ink))).StatusCode);
        fixture.Client.DefaultRequestHeaders.Add("X-Test-User", "staff");
        Assert.Equal(HttpStatusCode.Forbidden, (await fixture.Client.GetAsync(route)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await fixture.Client.PutAsJsonAsync(route, Change(Ink))).StatusCode);
    }

    [Fact]
    public async Task Invalid_or_oversized_ink_is_rejected_before_saving()
    {
        await using var fixture = await ArchiveFixture.Create();
        await fixture.Save("Counter order", null);
        var route = fixture.SheetRoute + "/signatures/design";
        object[][] invalid =
        [
            [new { erase = false, points = Array.Empty<object>() }],
            [new { erase = false, points = new[] { new { x = 901, y = 0 } } }],
            [new { erase = false, points = new[] { new { x = 0, y = 221 } } }],
            [new { erase = false, points = new[] { new { y = 1 } } }],
            [new { points = new[] { new { x = 1, y = 1 } } }],
            Enumerable.Repeat(Ink[0], 1001).ToArray(),
            [new { erase = false, points = Enumerable.Repeat(new { x = 1, y = 1 }, 20001) }],
        ];
        foreach (var strokes in invalid)
            Assert.Equal(HttpStatusCode.BadRequest, (await fixture.Client.PutAsJsonAsync(route, Change(strokes))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await fixture.Client.PutAsJsonAsync(route, Change(Ink, requestId: Guid.Empty))).StatusCode);
        Assert.Equal(JsonValueKind.Null, (await Read(await fixture.Client.GetAsync(route))).GetProperty("version").ValueKind);
    }
}
