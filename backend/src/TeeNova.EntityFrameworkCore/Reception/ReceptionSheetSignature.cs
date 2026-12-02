using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using TeeNova.Reception;

namespace TeeNova.EntityFrameworkCore.Reception;

internal sealed class ReceptionSheetSignature
{
    public Guid SheetId { get; set; }
    public string Kind { get; set; } = null!;
    public string StrokesJson { get; set; } = null!;
    public Guid Version { get; set; }
    public Guid RequestId { get; set; }
    public Guid? PreviousVersion { get; set; }
}

internal sealed class ReceptionSheetSignatureConfiguration : IEntityTypeConfiguration<ReceptionSheetSignature>
{
    public void Configure(EntityTypeBuilder<ReceptionSheetSignature> builder)
    {
        builder.ToTable("ReceptionSheetSignatures");
        builder.HasKey(x => new { x.SheetId, x.Kind });
        builder.Property(x => x.Kind).HasMaxLength(6);
        builder.HasOne<ReceptionSheet>().WithMany().HasForeignKey(x => x.SheetId).OnDelete(DeleteBehavior.Cascade);
    }
}
