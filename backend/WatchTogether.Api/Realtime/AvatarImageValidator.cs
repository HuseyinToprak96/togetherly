using System.Buffers.Binary;

namespace WatchTogether.Api.Realtime;

public static class AvatarImageValidator
{
    public const int MaximumUploadBytes = 1024 * 1024;
    private const int MaximumDimension = 2048;
    private const long MaximumPixels = 4_194_304;

    public static bool TryGetContentType(byte[] bytes, out string contentType)
    {
        contentType = "";
        var image = bytes.AsSpan();
        int width;
        int height;

        if (IsPng(image) && TryGetPngDimensions(image, out width, out height))
            contentType = "image/png";
        else if (IsJpeg(image) && TryGetJpegDimensions(image, out width, out height))
            contentType = "image/jpeg";
        else if (IsWebp(image) && TryGetWebpDimensions(image, out width, out height))
            contentType = "image/webp";
        else
            return false;

        return width is > 0 and <= MaximumDimension &&
               height is > 0 and <= MaximumDimension &&
               (long)width * height <= MaximumPixels;
    }

    private static bool IsPng(ReadOnlySpan<byte> image) =>
        image.Length >= 24 &&
        image[..8].SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) &&
        image[12..16].SequenceEqual("IHDR"u8);

    private static bool TryGetPngDimensions(ReadOnlySpan<byte> image, out int width, out int height)
    {
        width = 0;
        height = 0;
        if (BinaryPrimitives.ReadUInt32BigEndian(image[8..12]) != 13) return false;
        var imageWidth = BinaryPrimitives.ReadUInt32BigEndian(image[16..20]);
        var imageHeight = BinaryPrimitives.ReadUInt32BigEndian(image[20..24]);
        if (imageWidth > int.MaxValue || imageHeight > int.MaxValue) return false;
        width = (int)imageWidth;
        height = (int)imageHeight;
        return true;
    }

    private static bool IsJpeg(ReadOnlySpan<byte> image) =>
        image.Length >= 4 && image[0] == 0xff && image[1] == 0xd8;

    private static bool TryGetJpegDimensions(ReadOnlySpan<byte> image, out int width, out int height)
    {
        width = 0;
        height = 0;
        var offset = 2;
        while (offset + 3 < image.Length)
        {
            if (image[offset++] != 0xff) continue;
            while (offset < image.Length && image[offset] == 0xff) offset++;
            if (offset >= image.Length) return false;

            var marker = image[offset++];
            if (marker is 0xd8 or 0xd9 or 0x01 or >= 0xd0 and <= 0xd7) continue;
            if (offset + 2 > image.Length) return false;

            var segmentLength = BinaryPrimitives.ReadUInt16BigEndian(image[offset..]);
            if (segmentLength < 2 || offset + segmentLength > image.Length) return false;
            if (IsStartOfFrame(marker))
            {
                if (segmentLength < 7) return false;
                height = BinaryPrimitives.ReadUInt16BigEndian(image[(offset + 3)..]);
                width = BinaryPrimitives.ReadUInt16BigEndian(image[(offset + 5)..]);
                return true;
            }

            offset += segmentLength;
        }

        return false;
    }

    private static bool IsStartOfFrame(byte marker) =>
        marker is 0xc0 or 0xc1 or 0xc2 or 0xc3 or 0xc5 or 0xc6 or 0xc7 or 0xc9 or 0xca or 0xcb or 0xcd or 0xce or 0xcf;

    private static bool IsWebp(ReadOnlySpan<byte> image) =>
        image.Length >= 25 &&
        image[..4].SequenceEqual("RIFF"u8) &&
        image[8..12].SequenceEqual("WEBP"u8);

    private static bool TryGetWebpDimensions(ReadOnlySpan<byte> image, out int width, out int height)
    {
        width = 0;
        height = 0;
        if (image[12..16].SequenceEqual("VP8X"u8) && image.Length >= 30)
        {
            width = 1 + ReadUInt24LittleEndian(image[24..27]);
            height = 1 + ReadUInt24LittleEndian(image[27..30]);
            return true;
        }

        if (image[12..16].SequenceEqual("VP8L"u8) && image.Length >= 25 && image[20] == 0x2f)
        {
            width = 1 + image[21] + ((image[22] & 0x3f) << 8);
            height = 1 + ((image[22] >> 6) & 0x03) + (image[23] << 2) + ((image[24] & 0x0f) << 10);
            return true;
        }

        if (image[12..16].SequenceEqual("VP8 "u8) &&
            image.Length >= 30 &&
            image[23] == 0x9d && image[24] == 0x01 && image[25] == 0x2a)
        {
            width = BinaryPrimitives.ReadUInt16LittleEndian(image[26..28]) & 0x3fff;
            height = BinaryPrimitives.ReadUInt16LittleEndian(image[28..30]) & 0x3fff;
            return true;
        }

        return false;
    }

    private static int ReadUInt24LittleEndian(ReadOnlySpan<byte> value) =>
        value[0] | (value[1] << 8) | (value[2] << 16);
}
