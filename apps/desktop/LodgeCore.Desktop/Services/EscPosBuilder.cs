using System;
using System.Collections.Generic;
using System.Text;

namespace LodgeCore.Desktop.Services;

public class EscPosBuilder
{
    public static readonly byte[] Init         = { 0x1B, 0x40 };          // ESC @
    public static readonly byte[] AlignLeft    = { 0x1B, 0x61, 0x00 };    // ESC a 0
    public static readonly byte[] AlignCenter  = { 0x1B, 0x61, 0x01 };    // ESC a 1
    public static readonly byte[] AlignRight   = { 0x1B, 0x61, 0x02 };    // ESC a 2
    public static readonly byte[] BoldOn       = { 0x1B, 0x45, 0x01 };    // ESC E 1
    public static readonly byte[] BoldOff      = { 0x1B, 0x45, 0x00 };    // ESC E 0
    public static readonly byte[] DoubleHeight = { 0x1D, 0x21, 0x01 };    // GS  ! - double height, normal width
    public static readonly byte[] DoubleSize   = { 0x1D, 0x21, 0x11 };    // GS  ! - double width+height
    public static readonly byte[] NormalSize   = { 0x1D, 0x21, 0x00 };    // GS  ! - normal
    public static readonly byte[] InvertOn     = { 0x1D, 0x42, 0x01 };    // GS  B 1 - invert colors
    public static readonly byte[] InvertOff    = { 0x1D, 0x42, 0x00 };    // GS  B 0
    public static readonly byte[] LineFeed     = { 0x0A };
    public static readonly byte[] CutFull      = { 0x1D, 0x56, 0x41, 0x00 }; // GS V 65 0: Feed and Full Cut
    public static readonly byte[] CutPartial   = { 0x1D, 0x56, 0x42, 0x00 }; // GS V 66 0: Feed and Partial Cut
    public static readonly byte[] OpenDrawer   = { 0x1B, 0x70, 0x00, 0x19, 0xFA }; // Cash drawer kick

    private readonly List<byte[]> _doc = new();
    private readonly PrinterProfile _profile;
    private readonly int _width;

    public EscPosBuilder(PrinterProfile profile)
    {
        _profile = profile;
        _width = profile.PaperWidth > 0 ? profile.PaperWidth : 48; // default to 80mm
        _doc.Add(Init);
    }

    public static string SanitizeForThermal(string? text)
    {
        if (string.IsNullOrEmpty(text)) return string.Empty;

        var sb = new StringBuilder(text.Length + 8);
        foreach (var ch in text)
        {
            switch (ch)
            {
                case '\u00B7': // · middle dot
                case '\u2022': // • bullet
                case '\u25CF': // ●
                    sb.Append(" | ");
                    break;
                case '\u2013': // – en dash
                case '\u2014': // — em dash
                case '\u2212': // − minus
                    sb.Append('-');
                    break;
                case '\u2026': // … ellipsis
                    sb.Append("...");
                    break;
                case '\u2018':
                case '\u2019':
                    sb.Append('\'');
                    break;
                case '\u201C':
                case '\u201D':
                    sb.Append('"');
                    break;
                case '\u20A6': // ₦ Naira
                    sb.Append("NGN ");
                    break;
                case '\u00A0': // NBSP
                    sb.Append(' ');
                    break;
                default:
                    if (ch == '\n' || ch == '\r' || ch == '\t' || (ch >= 0x20 && ch <= 0x7E))
                        sb.Append(ch);
                    else
                        sb.Append(' ');
                    break;
            }
        }
        return sb.ToString();
    }

    public static List<string> WordWrap(string? text, int maxWidth)
    {
        var result = new List<string>();
        var sanitized = SanitizeForThermal(text).Replace("\r\n", "\n").Replace('\r', '\n');
        if (maxWidth <= 0) maxWidth = 32;

        foreach (var paragraph in sanitized.Split('\n'))
        {
            var trimmed = paragraph.Trim();
            if (trimmed.Length == 0) continue;

            var words = trimmed.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            var current = new StringBuilder();

            foreach (var word in words)
            {
                if (word.Length > maxWidth)
                {
                    if (current.Length > 0)
                    {
                        result.Add(current.ToString());
                        current.Clear();
                    }
                    int idx = 0;
                    while (idx < word.Length)
                    {
                        int chunk = Math.Min(maxWidth, word.Length - idx);
                        result.Add(word.Substring(idx, chunk));
                        idx += chunk;
                    }
                    continue;
                }

                if (current.Length == 0)
                {
                    current.Append(word);
                }
                else if (current.Length + 1 + word.Length <= maxWidth)
                {
                    current.Append(' ').Append(word);
                }
                else
                {
                    result.Add(current.ToString());
                    current.Clear();
                    current.Append(word);
                }
            }

            if (current.Length > 0)
            {
                result.Add(current.ToString());
            }
        }

        return result;
    }

    public void AddLineFeed(int count = 1)
    {
        for (int i = 0; i < count; i++) _doc.Add(LineFeed);
    }

    public void AddDivider(char c = '-')
    {
        AddLine(new string(c, _width));
    }

    public void AddText(string text)
    {
        _doc.Add(Encoding.ASCII.GetBytes(SanitizeForThermal(text)));
    }

    public void AddLine(string text)
    {
        var clean = SanitizeForThermal(text).TrimEnd();
        _doc.Add(Encoding.ASCII.GetBytes(clean + "\n"));
    }

    public void AddWrappedLines(string? text, int? maxWidth = null)
    {
        int width = maxWidth ?? _width;
        foreach (var line in WordWrap(text, width))
        {
            AddLine(line);
        }
    }

    public void AddCommand(byte[] cmd)
    {
        _doc.Add(cmd);
    }

    public void AddRow(string left, string right, bool isDoubleWidth = false)
    {
        var cleanLeft = SanitizeForThermal(left).Trim();
        var cleanRight = SanitizeForThermal(right).Trim();
        int effectiveWidth = isDoubleWidth ? Math.Max(16, _width / 2) : _width;

        if (cleanLeft.Length + 1 + cleanRight.Length <= effectiveWidth)
        {
            int spaces = effectiveWidth - cleanLeft.Length - cleanRight.Length;
            AddLine(cleanLeft + new string(' ', Math.Max(1, spaces)) + cleanRight);
            return;
        }

        // If left is a short metadata label (e.g. "Outlet:", "Receipt #:") and right is long,
        // print label cleanly on left and word-wrap the value neatly without splitting words.
        if (cleanLeft.EndsWith(':') && cleanLeft.Length <= 14)
        {
            var valueLines = WordWrap(cleanRight, effectiveWidth - 2);
            if (valueLines.Count == 1 && cleanLeft.Length + 1 + valueLines[0].Length <= effectiveWidth)
            {
                int sp = effectiveWidth - cleanLeft.Length - valueLines[0].Length;
                AddLine(cleanLeft + new string(' ', Math.Max(1, sp)) + valueLines[0]);
                return;
            }
            AddLine(cleanLeft);
            foreach (var vLine in valueLines)
            {
                AddLine("  " + vLine);
            }
            return;
        }

        // For item rows ("1x Long Treatment Name" + "NGN 50,000.00"):
        // Wrap the left description cleanly, right-align the total on the final line.
        var wrappedLeft = WordWrap(cleanLeft, effectiveWidth);
        if (wrappedLeft.Count == 0)
        {
            AddLine(cleanRight.PadLeft(effectiveWidth));
            return;
        }

        for (int i = 0; i < wrappedLeft.Count - 1; i++)
        {
            AddLine(wrappedLeft[i]);
        }

        var lastLeft = wrappedLeft[^1];
        if (lastLeft.Length + 1 + cleanRight.Length <= effectiveWidth)
        {
            int spaces = effectiveWidth - lastLeft.Length - cleanRight.Length;
            AddLine(lastLeft + new string(' ', Math.Max(1, spaces)) + cleanRight);
        }
        else
        {
            AddLine(lastLeft);
            AddLine(cleanRight.PadLeft(effectiveWidth));
        }
    }

    public void Add3ColRow(string left, string center, string right)
    {
        int leftW = _width / 3;
        int rightW = _width / 3;
        int centerW = _width - leftW - rightW;

        string l = SanitizeForThermal(left).PadRight(leftW);
        string c = SanitizeForThermal(center).PadLeft(centerW / 2).PadRight(centerW);
        string r = SanitizeForThermal(right).PadLeft(rightW);

        AddLine(Truncate(l, leftW) + Truncate(c, centerW) + Truncate(r, rightW));
    }

    public void Add4ColRow(string c1, string c2, string c3, string c4, int w1, int w2, int w3, int w4)
    {
        string l1 = SanitizeForThermal(c1).PadRight(w1);
        string l2 = SanitizeForThermal(c2).PadRight(w2);
        string l3 = SanitizeForThermal(c3).PadLeft(w3);
        string l4 = SanitizeForThermal(c4).PadLeft(w4);
        AddLine(Truncate(l1, w1) + Truncate(l2, w2) + Truncate(l3, w3) + Truncate(l4, w4));
    }

    private string Truncate(string s, int max) =>
        s.Length <= max ? s : s.Substring(0, Math.Max(0, max - 3)) + "...";

    public void PrintHeader(string title)
    {
        AddCommand(AlignCenter);

        if (_profile.LogoEnabled && !string.IsNullOrEmpty(_profile.LogoBitmapBase64))
        {
            // Placeholder for GS v 0 raster print
        }

        var hotelName = SanitizeForThermal(_profile.HotelName ?? "LodgeCore PMS").Trim();
        if (string.IsNullOrWhiteSpace(hotelName)) hotelName = "LodgeCore PMS";

        // Use DoubleSize only when the name fits cleanly on one double-width line.
        // For longer names (like boutique spas), use Bold + DoubleHeight and word-wrap cleanly
        // so words never break mid-character.
        AddCommand(BoldOn);
        if (hotelName.Length <= _width / 2)
        {
            AddCommand(DoubleSize);
            AddLine(hotelName.ToUpperInvariant());
        }
        else
        {
            AddCommand(DoubleHeight);
            AddWrappedLines(hotelName, _width);
        }
        AddCommand(NormalSize);
        AddCommand(BoldOff);

        // Split contact/address segments onto clean, individual centered lines so
        // phone numbers and street addresses never break mid-token or print garbled bullets.
        if (!string.IsNullOrWhiteSpace(_profile.HotelAddress))
        {
            var rawParts = SanitizeForThermal(_profile.HotelAddress)
                .Replace("\r\n", "\n")
                .Replace('\r', '\n')
                .Split(new[] { '\n', '|' }, StringSplitOptions.RemoveEmptyEntries);

            foreach (var part in rawParts)
            {
                var trimmed = part.Trim();
                if (trimmed.Length == 0) continue;
                AddWrappedLines(trimmed, _width);
            }
        }

        AddDivider('=');
        AddCommand(BoldOn);
        AddWrappedLines(title.ToUpperInvariant(), _width);
        AddCommand(BoldOff);
        AddDivider('=');
        AddCommand(AlignLeft);
    }

    public byte[] Build()
    {
        int total = 0;
        foreach (var a in _doc) total += a.Length;
        var result = new byte[total];
        int offset = 0;
        foreach (var a in _doc) { Buffer.BlockCopy(a, 0, result, offset, a.Length); offset += a.Length; }
        return result;
    }
}
