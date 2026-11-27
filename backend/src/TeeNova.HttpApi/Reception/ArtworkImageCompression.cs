using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Formats;
using SixLabors.ImageSharp.Formats.Jpeg;
using SixLabors.ImageSharp.Formats.Png;
using SixLabors.ImageSharp.Formats.Webp;
using SixLabors.ImageSharp.PixelFormats;
using SixLabors.ImageSharp.Processing;

namespace TeeNova.Reception;

internal static class ArtworkImageCompression
{
    internal const int ThumbnailEdge = 320;

    internal static async Task<byte[]> Prepare(byte[] source, string mime, int targetBytes, CancellationToken ct)
    {
        using var input = new MemoryStream(source, writable: false);
        var options = new DecoderOptions { MaxFrames = 1 };
        var info = await Image.IdentifyAsync(options, input, ct);
        if (info.Metadata.DecodedImageFormat?.DefaultMimeType != mime)
            throw new InvalidDataException("文件内容与图片格式不符，请重新选择。");

        var pixels = (long)info.Width * info.Height;
        // TargetSize can still require a full source decode for some formats.
        if (pixels > 64_000_000)
            throw new InvalidDataException("原图超过 6400 万像素，请缩小后上传。");
        var thumbnail = source.Length > targetBytes || pixels > 30_000_000;
        input.Position = 0;
        using var image = await Image.LoadAsync<Rgba32>(new DecoderOptions {
            MaxFrames = 1, TargetSize = thumbnail ? new Size(ThumbnailEdge, ThumbnailEdge) : null
        }, input, ct);
        if (!thumbnail) return source;

        image.Mutate(x => x.AutoOrient());
        IImageEncoder encoder = mime switch
        {
            "image/jpeg" => new JpegEncoder { Quality = 60, SkipMetadata = true },
            "image/webp" => new WebpEncoder { Quality = 60, SkipMetadata = true },
            _ => new PngEncoder { ColorType = PngColorType.RgbWithAlpha, BitDepth = PngBitDepth.Bit8, SkipMetadata = true }
        };
        var edge = Math.Min(ThumbnailEdge, Math.Max(image.Width, image.Height));
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            image.Mutate(x => x.Resize(new ResizeOptions { Size = new(edge, edge), Mode = ResizeMode.Max }));
            using var output = new MemoryStream();
            await image.SaveAsync(output, encoder, ct);
            if (output.Length <= targetBytes || edge == 1) return output.ToArray();
            edge = Math.Max(1, edge / 2);
        }
    }
}
