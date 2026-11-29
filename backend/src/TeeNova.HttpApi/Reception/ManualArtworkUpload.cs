using Microsoft.AspNetCore.Http;
using PdfSharp.Pdf.IO;

namespace TeeNova.Reception;

internal sealed record ManualArtworkUpload(Guid Id, IReadOnlyList<GmailFile> Files,
    byte[] SourceFingerprint, int OriginalBytes, int StoredBytes, IReadOnlyList<string> CompressedFiles)
{
    internal const int MaxBytes = 8 * 1024 * 1024;
    internal const int MaxSourceBytes = 48 * 1024 * 1024;
    internal const string SourceLimitMessage = "每批原文件合计最多 48 MiB，请分批上传或缩小单个文件。";
    private static readonly SemaphoreSlim Decoders = new(2);

    internal static async Task<ManualArtworkUpload> Read(IFormCollection form, CancellationToken ct, string pdfRenderer = "pdftocairo")
    {
        if (!Guid.TryParseExact(form["uploadId"].ToString(), "D", out var id) || id == Guid.Empty)
            throw new InvalidDataException("上传编号无效，请重新选择文件。");
        if (form.Files.Count is 0 or > 10)
            throw new InvalidDataException("每次请选择 1 至 10 个设计稿。");
        if (form.Files.Sum(f => f.Length) > MaxSourceBytes)
            throw new InvalidDataException(SourceLimitMessage);

        var files = new List<GmailFile>(form.Files.Count);
        for (var slot = 0; slot < form.Files.Count; slot++)
        {
            var upload = form.Files.GetFile($"file{slot}");
            if (upload == null)
                throw new InvalidDataException("文件列表不完整，请重新选择。");
            if (upload.Length == 0)
                throw new InvalidDataException("设计稿不能为空文件。");
            var name = Path.GetFileName(upload.FileName.Replace('\\', '/')).Trim();
            if (name.Length is 0 or > 200 || name.Any(char.IsControl))
                throw new InvalidDataException("文件名称无效，请使用 1 至 200 个字符。");
            var mime = Path.GetExtension(name).ToLowerInvariant() switch
            {
                ".jpg" or ".jpeg" or ".jfif" => "image/jpeg",
                ".png" => "image/png",
                ".webp" => "image/webp",
                ".pdf" => "application/pdf",
                _ => throw new InvalidDataException("请选择 PNG、PDF、JPEG 或 WebP 设计稿。")
            };
            using var input = upload.OpenReadStream();
            var bytes = new byte[checked((int)upload.Length)];
            await input.ReadExactlyAsync(bytes, ct);
            files.Add(new(slot, name, mime, bytes));
        }
        var fingerprint = GmailArtworkStore.UploadFingerprint(files);
        var original = files.Sum(f => f.Bytes.Length);
        var compressed = await PrepareFiles(files, validatePdfs: true, pdfRenderer, ct);
        return new(id, files, fingerprint, original, files.Sum(f => f.Bytes.Length), compressed);
    }

    internal static async Task<List<string>> PrepareFiles(List<GmailFile> files, bool validatePdfs, string pdfRenderer, CancellationToken ct)
    {
        var compressed = new List<string>();
        await Decoders.WaitAsync(ct);
        try
        {
            var images = files.Where(f => f.Mime != "application/pdf").OrderByDescending(f => f.Bytes.Length).ToArray();
            var pdfs = files.Where(f => f.Mime == "application/pdf").OrderBy(f => f.Bytes.Length).ToArray();
            var pdfBytes = pdfs.Sum(f => f.Bytes.Length);
            var originalImageBytes = images.Sum(f => f.Bytes.Length);
            var pdfBudget = MaxBytes - images.Sum(f => Math.Min(1024, f.Bytes.Length));
            for (var i = 0; i < pdfs.Length; i++)
            {
                var pdf = pdfs[i];
                var target = pdfBytes + originalImageBytes > MaxBytes ? pdfBudget / (pdfs.Length - i) : pdf.Bytes.Length;
                if (validatePdfs || pdf.Bytes.Length > target)
                {
                    if (!pdf.Bytes.AsSpan().StartsWith("%PDF-"u8)) throw new InvalidDataException("文件内容与 PDF 格式不符。");
                    using var input = new MemoryStream(pdf.Bytes, writable: false);
                    using var document = PdfReader.Open(input, PdfDocumentOpenMode.Modify);
                    if (document.PageCount < 1 || document.SecuritySettings.IsEncrypted)
                        throw new InvalidDataException("PDF 已加密或没有页面。");
                    if (pdf.Bytes.Length > target)
                    {
                        var bytes = ArtworkPdfCompression.Compress(pdf.Bytes, target, ct);
                        if (bytes == null || bytes.Length > target)
                            bytes = await ArtworkPdfCompression.Thumbnail(pdf.Bytes, document, target, pdfRenderer, ct) ?? bytes;
                        if (bytes != null && bytes.Length < pdf.Bytes.Length)
                        {
                            files[files.IndexOf(pdf)] = pdf with { Bytes = bytes };
                            pdfBytes -= pdf.Bytes.Length - bytes.Length;
                            pdfBudget -= bytes.Length;
                            compressed.Add(pdf.Name);
                            continue;
                        }
                    }
                }
                pdfBudget -= pdf.Bytes.Length;
            }

            var remaining = MaxBytes - pdfBytes;
            var pendingBytes = originalImageBytes;
            for (var i = 0; i < images.Length; i++)
            {
                var file = images[i];
                var target = pendingBytes <= remaining ? remaining - (pendingBytes - file.Bytes.Length)
                    : remaining / (images.Length - i);
                var bytes = await ArtworkImageCompression.Prepare(file.Bytes, file.Mime, target, ct);
                if (!ReferenceEquals(bytes, file.Bytes))
                {
                    files[files.IndexOf(file)] = file with { Bytes = bytes };
                    compressed.Add(file.Name);
                }
                remaining -= bytes.Length;
                pendingBytes -= file.Bytes.Length;
            }
            if (remaining < 0)
                throw new InvalidDataException("自动压缩后仍超过 8 MiB，请分批上传或缩小 PDF。");
            return compressed;
        }
        catch (InvalidDataException) { throw; }
        catch (Exception e) when (e is not OperationCanceledException and not OutOfMemoryException)
        {
            throw new InvalidDataException("文件内容损坏、已加密或与扩展名不符，请重新导出后上传。", e);
        }
        finally { Decoders.Release(); }
    }
}
