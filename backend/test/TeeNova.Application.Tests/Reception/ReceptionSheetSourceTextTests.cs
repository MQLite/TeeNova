using Microsoft.AspNetCore.Mvc;
using System.Reflection;
using TeeNova.AiOrderImports;
using TeeNova.AiOrderImports.Recognition;
using TeeNova.Reception;
using Volo.Abp.Domain.Entities;
using Volo.Abp.Domain.Repositories;

namespace TeeNova.Tests.Reception;

public class ReceptionSheetSourceTextTests
{
    private readonly ReceptionSheet sheet = new(Guid.NewGuid(), "Customer", "", null, "");
    private readonly Guid importId = Guid.NewGuid();
    private readonly Guid adminId = Guid.NewGuid();

    [Fact]
    public async Task Saving_reopening_retrying_and_replacing_keep_the_photo_and_text_independent()
    {
        var photo = new ReceptionPhotoSource(Guid.NewGuid(), Guid.NewGuid());
        sheet.SetSourcePhoto(photo);
        var document = Document("text/plain");
        var controller = Controller(document);
        var input = new ReceptionSheetsController.SheetInput("Customer", "", null, "",
            Version: sheet.ConcurrencyStamp, SourceText: new(importId, document.Id));
        var saved = await Save(controller, input);
        Assert.Equal(input.SourceText, saved.SourceText);
        Assert.Equal(photo, saved.SourcePhoto);
        Assert.Equal(saved, await controller.Get(sheet.Id, default));

        // A lost response may be retried after retention deletes the original.
        document.MarkContentDeleted(DateTime.UtcNow);
        Assert.Equal(saved, await Save(controller, input));

        var legacyEdit = new ReceptionSheetsController.SheetInput("Updated", "", null, "", Version: saved.Version);
        var edited = await Save(controller, legacyEdit);
        Assert.Equal(input.SourceText, edited.SourceText);

        var replacement = Document("text/plain");
        controller = Controller(replacement);
        var replace = legacyEdit with { SourceText = new(importId, replacement.Id), ReplaceSourceText = true };
        Assert.IsType<ConflictObjectResult>(await controller.Save(sheet.Id, replace, default));
        var replaced = await Save(controller, replace with { Version = edited.Version });
        Assert.Equal(replace.SourceText, replaced.SourceText);
        var cleared = await Save(controller, legacyEdit with { Version = replaced.Version, ReplaceSourceText = true });
        Assert.Null(cleared.SourceText);
        Assert.Equal(photo, cleared.SourcePhoto);
    }

    [Theory]
    [InlineData("missing")]
    [InlineData("foreign")]
    [InlineData("deleted")]
    [InlineData("photo")]
    [InlineData("other-contract")]
    public async Task Rejects_invalid_text_source_links(string reason)
    {
        var document = Document(reason == "photo" ? "image/jpeg" : "text/plain");
        if (reason == "deleted") document.MarkContentDeleted(DateTime.UtcNow);
        var controller = Controller(document, reason == "other-contract" ? "other" : ReceptionRecognition.Contract);
        var input = new ReceptionSheetsController.SheetInput("Customer", "", null, "", Version: sheet.ConcurrencyStamp,
            SourceText: new(reason == "foreign" ? Guid.NewGuid() : importId, reason == "missing" ? Guid.NewGuid() : document.Id));
        Assert.IsType<BadRequestObjectResult>(await controller.Save(sheet.Id, input, default));
        Assert.Null(sheet.ReadSourceText());
    }

    [Fact]
    public async Task Adding_handwriting_to_a_saved_photo_keeps_both_originals()
    {
        var document = Document("image/jpeg");
        var photo = new ReceptionPhotoSource(importId, document.Id);
        sheet.SetSourcePhoto(photo);
        var controller = Controller(document);
        var input = new ReceptionSheetsController.SheetInput("Customer", "", null, "",
            Version: sheet.ConcurrencyStamp, SourcePhoto: photo, Handwriting: [new(false, [new(10, 20)])]);
        await Save(controller, input);
        var reopened = await controller.Get(sheet.Id, default);
        Assert.Equal(photo, reopened.SourcePhoto);
        Assert.Single(reopened.Handwriting!);
    }

    [Fact]
    public async Task A_text_only_first_save_can_be_retried_then_extended_with_handwriting()
    {
        var document = Document("text/plain");
        var controller = Controller(document);
        var text = new ReceptionTextSource(importId, document.Id);
        // Simulate a completed insert whose response never reached the client.
        sheet.Revise("", "", null, "", null, null, null, null);
        sheet.SetSourceText(text);
        var retry = new ReceptionSheetsController.SheetInput(null, null, null, null, SourceText: text);
        var saved = await Save(controller, retry);
        Assert.Equal(text, saved.SourceText);
        var edited = await Save(controller, retry with { Version = saved.Version, SourceText = null,
            Handwriting = [new(false, [new(10, 20)])] });
        Assert.Equal(text, edited.SourceText);
        Assert.Single(edited.Handwriting!);
        Assert.Null(edited.SourcePhoto);
    }

    [Fact]
    public async Task Payment_marks_survive_retries_legacy_edits_and_reopening_until_explicitly_replaced()
    {
        var controller = Controller(Document("text/plain"));
        ReceptionPayment[] marks = [new(50, "EFTPOS"), new(30.45m, "Cash")];
        var input = new ReceptionSheetsController.SheetInput("Customer", "", null, "", Version: sheet.ConcurrencyStamp,
            Payments: marks);
        var saved = await Save(controller, input);
        Assert.Equal(marks, (await controller.Get(sheet.Id, default)).Payments);
        Assert.Equal(saved.Version, (await Save(controller, input)).Version);
        Assert.Null(saved.TotalPrice);
        Assert.Null(saved.Deposit);
        var legacy = await Save(controller, input with { Customer = "Corrected", Payments = null, Version = saved.Version });
        Assert.Equal(marks, legacy.Payments);
        Assert.IsType<ConflictObjectResult>(await controller.Save(sheet.Id, input with { Payments = [] }, default));
        Assert.IsType<BadRequestResult>(await controller.Save(sheet.Id, input with { Version = legacy.Version,
            Payments = [new(20, "X")] }, default));
        var cleared = await Save(controller, input with { Payments = [], Version = legacy.Version });
        Assert.Empty(cleared.Payments!);
    }

    [Fact]
    public async Task Extended_handwriting_round_trips_and_rejects_points_below_the_last_section()
    {
        var controller = Controller(Document("text/plain"));
        ReceptionSheetsController.InkPoint[] points = [new(20, 20), new(40, 1450), new(1800, 3600)];
        var input = new ReceptionSheetsController.SheetInput("Customer", "", null, "", Version: sheet.ConcurrencyStamp,
            Handwriting: [new(false, points)]);
        var saved = await Save(controller, input);
        var invalid = input with { Version = saved.Version, Handwriting = [new(false, [new(100, 3601)])] };
        Assert.IsType<BadRequestObjectResult>(await controller.Save(sheet.Id, invalid, default));
        Assert.Equal(points, Assert.Single((await controller.Get(sheet.Id, default)).Handwriting!).Points);
    }

    private async Task<ReceptionSheetsController.SheetDto> Save(ReceptionSheetsController controller,
        ReceptionSheetsController.SheetInput input) =>
        Assert.IsType<ReceptionSheetsController.SheetDto>(
            Assert.IsType<OkObjectResult>(await controller.Save(sheet.Id, input, default)).Value);

    private AiOrderSourceDocument Document(string contentType) => new(Guid.NewGuid(), importId, 1,
        AiOrderCaptureMethod.Upload, "private-key", contentType, 10, null, new string('0', 64), null, adminId,
        DateTime.UtcNow, null);

    private ReceptionSheetsController Controller(AiOrderSourceDocument document, string contract = ReceptionRecognition.Contract) =>
        new(SingleEntityRepository<ReceptionSheet>.For(sheet),
            SingleEntityRepository<AiOrderImport>.For(new(importId, adminId, contract, "key", new string('0', 64), "standard")),
            SingleEntityRepository<AiOrderSourceDocument>.For(document), null!, null!, null!);

    public class SingleEntityRepository<T> : DispatchProxy where T : class, IEntity<Guid>
    {
        private T entity = null!;

        public static IRepository<T, Guid> For(T entity)
        {
            var proxy = Create<IRepository<T, Guid>, SingleEntityRepository<T>>();
            ((SingleEntityRepository<T>)(object)proxy).entity = entity;
            return proxy;
        }

        protected override object? Invoke(MethodInfo? method, object?[]? args)
        {
            switch (method?.Name)
            {
                case "FindAsync":
                case "GetAsync":
                    return Task.FromResult(Equals(entity.Id, args![0]) ? entity : null);
                case "UpdateAsync":
                    Assert.Same(entity, args![0]);
                    ((IHasConcurrencyStamp)entity).ConcurrencyStamp = Guid.NewGuid().ToString();
                    return Task.FromResult(entity);
                default:
                    throw new NotSupportedException(method?.Name);
            }
        }
    }
}
