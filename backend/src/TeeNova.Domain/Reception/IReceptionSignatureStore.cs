using System.Text.Json.Serialization;

namespace TeeNova.Reception;

public sealed record SignaturePoint([property: JsonRequired] double X, [property: JsonRequired] double Y);
public sealed record SignatureStroke([property: JsonRequired] bool Erase, SignaturePoint[] Points);
public sealed record ReceptionSignature(SignatureStroke[] Strokes, Guid? Version);

public enum SignatureSaveStatus { Saved, MissingSheet, Conflict }
public sealed record SignatureSaveResult(SignatureSaveStatus Status, Guid? Version = null);

public interface IReceptionSignatureStore
{
    Task<ReceptionSignature?> ReadAsync(Guid sheetId, string kind, CancellationToken ct);
    Task<SignatureSaveResult> SaveAsync(Guid sheetId, string kind, SignatureStroke[] strokes,
        Guid? version, Guid requestId, CancellationToken ct);
}
