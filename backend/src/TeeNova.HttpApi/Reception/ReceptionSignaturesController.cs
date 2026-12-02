using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TeeNova.Auth;
using Volo.Abp.Auditing;
using Volo.Abp.Uow;

namespace TeeNova.Reception;

[ApiController, DisableAuditing]
[Authorize(Roles = TeeNovaRoles.Admin)]
[Route("api/admin/reception-sheets/{sheetId:guid}/signatures/{kind}")]
[UnitOfWork(IsDisabled = true)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public class ReceptionSignaturesController(IReceptionSignatureStore signatures) : TeeNovaControllerBase
{
    public sealed record SaveInput(SignatureStroke[] Strokes, [property: JsonRequired] Guid? Version, Guid RequestId);

    [HttpGet]
    public async Task<IActionResult> Get(Guid sheetId, string kind, CancellationToken ct)
    {
        if (kind is not ("design" or "pickup")) return NotFound();
        var signature = await signatures.ReadAsync(sheetId, kind, ct);
        return signature is null ? NotFound() : Ok(signature);
    }

    [HttpPut]
    [RequestSizeLimit(2 * 1024 * 1024)]
    public async Task<IActionResult> Save(Guid sheetId, string kind, SaveInput input, CancellationToken ct)
    {
        if (kind is not ("design" or "pickup")) return NotFound();
        if (input.RequestId == Guid.Empty || !ValidInk(input.Strokes))
            return BadRequest(new { message = "签名笔画或请求编号无效。" });
        var saved = await signatures.SaveAsync(sheetId, kind, input.Strokes, input.Version, input.RequestId, ct);
        return saved.Status switch
        {
            SignatureSaveStatus.MissingSheet => NotFound(),
            SignatureSaveStatus.Conflict => Conflict(new { message = "这份签名已更新，请重新载入后核对。" }),
            _ => Ok(new ReceptionSignature(input.Strokes, saved.Version)),
        };
    }

    private static bool ValidInk(SignatureStroke[]? strokes)
    {
        if (strokes is null or { Length: > 1000 }) return false;
        var pointCount = 0;
        foreach (var stroke in strokes)
        {
            if (stroke?.Points is not { Length: > 0 } points || points.Length > 20000 - pointCount) return false;
            pointCount += points.Length;
            if (points.Any(p => p is null || !double.IsFinite(p.X) || !double.IsFinite(p.Y) ||
                p.X is < 0 or > 900 || p.Y is < 0 or > 220)) return false;
        }
        return true;
    }
}
