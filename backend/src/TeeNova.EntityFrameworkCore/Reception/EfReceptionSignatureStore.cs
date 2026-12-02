using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TeeNova.Reception;
using Volo.Abp.DependencyInjection;
using Volo.Abp.EntityFrameworkCore;
using Volo.Abp.Uow;

namespace TeeNova.EntityFrameworkCore.Reception;

[ExposeServices(typeof(IReceptionSignatureStore))]
internal sealed class EfReceptionSignatureStore(IDbContextProvider<TeeNovaDbContext> contexts, IUnitOfWorkManager work)
    : IReceptionSignatureStore, ITransientDependency
{
    public async Task<ReceptionSignature?> ReadAsync(Guid sheetId, string kind, CancellationToken ct)
    {
        using var unit = work.Begin(requiresNew: true, isTransactional: false);
        var db = await contexts.GetDbContextAsync();
        var entry = await (from sheet in db.ReceptionSheets
            where sheet.Id == sheetId
            join signature in db.Set<ReceptionSheetSignature>().Where(s => s.Kind == kind)
                on sheet.Id equals signature.SheetId into signatures
            from signature in signatures.DefaultIfEmpty()
            select new { Version = (Guid?)signature.Version, signature.StrokesJson }).SingleOrDefaultAsync(ct);
        await unit.CompleteAsync(ct);
        if (entry is null) return null;
        return new(entry.StrokesJson is null ? [] : JsonSerializer.Deserialize<SignatureStroke[]>(entry.StrokesJson)!, entry.Version);
    }

    public async Task<SignatureSaveResult> SaveAsync(Guid sheetId, string kind, SignatureStroke[] strokes,
        Guid? version, Guid requestId, CancellationToken ct)
    {
        var json = JsonSerializer.Serialize(strokes);
        using var tx = work.Begin(requiresNew: true, isTransactional: true);
        var db = await contexts.GetDbContextAsync();
        // The parent row exists even for the first signature, and is also locked on deletion.
        if (!await db.ReceptionSheetForUpdate(sheetId).AnyAsync(ct)) return new(SignatureSaveStatus.MissingSheet);

        var entries = db.Set<ReceptionSheetSignature>();
        var entry = await entries.SingleOrDefaultAsync(s => s.SheetId == sheetId && s.Kind == kind, ct);
        if (entry?.RequestId == requestId)
            return entry.PreviousVersion == version && entry.StrokesJson == json
                ? new(SignatureSaveStatus.Saved, entry.Version) : new(SignatureSaveStatus.Conflict);
        if (entry?.Version != version) return new(SignatureSaveStatus.Conflict);
        if (entry is null)
        {
            entry = new() { SheetId = sheetId, Kind = kind };
            entries.Add(entry);
        }
        entry.PreviousVersion = version;
        entry.Version = Guid.NewGuid();
        entry.RequestId = requestId;
        entry.StrokesJson = json;
        await tx.CompleteAsync(ct);
        return new(SignatureSaveStatus.Saved, entry.Version);
    }
}
