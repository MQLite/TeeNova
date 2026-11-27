using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Formats.Jpeg;
using SixLabors.ImageSharp.Formats.Png;
using SixLabors.ImageSharp.Formats.Webp;
using SixLabors.ImageSharp.Metadata.Profiles.Exif;
using SixLabors.ImageSharp.PixelFormats;
using TeeNova.Reception;

namespace TeeNova.Tests.Reception;

public sealed class ArtworkImageCompressionTests
{
    [Theory]
    [InlineData("image/png")]
    [InlineData("image/webp")]
    [InlineData("image/jpeg")]
    public async Task Thumbnail_fits_a_tight_byte_budget_and_preserves_the_file_type(string mime)
    {
        using var image = new Image<Rgba32>(640, 320);
        var random = new Random(42);
        image.ProcessPixelRows(rows => {
            for (var y = 0; y < rows.Height; y++)
                foreach (ref var pixel in rows.GetRowSpan(y))
                    pixel = new Rgba32((byte)random.Next(256), (byte)random.Next(256), (byte)random.Next(256), 128);
        });
        using var input = new MemoryStream();
        switch (mime)
        {
            case "image/png": image.SaveAsPng(input); break;
            case "image/webp": image.SaveAsWebp(input, new WebpEncoder { FileFormat = WebpFileFormatType.Lossless }); break;
            default:
                image.Metadata.ExifProfile = new ExifProfile();
                image.Metadata.ExifProfile.SetValue(ExifTag.Orientation, (ushort)6);
                image.SaveAsJpeg(input);
                break;
        }

        var bytes = await ArtworkImageCompression.Prepare(input.ToArray(), mime, 1500, default);
        Assert.InRange(bytes.Length, 1, 1500);
        Assert.Equal(mime, Image.DetectFormat(bytes).DefaultMimeType);
        using var thumbnail = Image.Load<Rgba32>(bytes);
        Assert.InRange(Math.Max(thumbnail.Width, thumbnail.Height), 1, 320);
        if (mime == "image/jpeg") Assert.Equal(thumbnail.Width * 2, thumbnail.Height);
        else
        {
            Assert.Equal(thumbnail.Height * 2, thumbnail.Width);
            Assert.Equal(128, thumbnail[0, 0].A);
        }
    }

    [Fact]
    public async Task Over_pixel_limit_becomes_a_thumbnail_even_when_file_bytes_fit()
    {
        using var image = new Image<L8>(6000, 5001);
        using var input = new MemoryStream();
        image.SaveAsPng(input, new PngEncoder { ColorType = PngColorType.Grayscale });
        Assert.True(input.Length < ManualArtworkUpload.MaxBytes);
        var bytes = await ArtworkImageCompression.Prepare(input.ToArray(), "image/png", ManualArtworkUpload.MaxBytes, default);
        Assert.Equal(new Size(320, 267), Image.Identify(bytes).Size);
    }
}
