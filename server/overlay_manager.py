"""GTZIP and Image Overlay Manager for CamViewer.

Handles:
- Detecting, parsing, and rendering vMix GT Title (.gtzip) packages as standalone SVG.
- Extracting and dynamically substituting editable text elements (TextBlock).
- Serving image overlays (PNG, JPG, SVG, WebP, GIF) per camera.
- Discovering and browsing locally installed vMix GT title presets.
"""
import base64
import html
import logging
import mimetypes
import os
from pathlib import Path
import re
import shutil
import urllib.parse
import uuid
import xml.etree.ElementTree as ET
import zipfile

log = logging.getLogger("camviewer.overlay")

# Common locations where vMix titles are installed on Windows
VMIX_PRESET_DIRS = [
    Path(r"C:\Program Files (x86)\vMix\titles"),
    Path(r"C:\Program Files\vMix\titles"),
]


# Comprehensive WPF and Web named colors table
WPF_NAMED_COLORS = {
    "transparent": (0, 0, 0, 0.0),
    "aliceblue": (240, 248, 255, 1.0),
    "antiquewhite": (250, 235, 215, 1.0),
    "aqua": (0, 255, 255, 1.0),
    "aquamarine": (127, 255, 212, 1.0),
    "azure": (240, 255, 255, 1.0),
    "beige": (245, 245, 220, 1.0),
    "bisque": (255, 228, 196, 1.0),
    "black": (0, 0, 0, 1.0),
    "blanchedalmond": (255, 235, 205, 1.0),
    "blue": (0, 0, 255, 1.0),
    "blueviolet": (138, 43, 226, 1.0),
    "brown": (165, 42, 42, 1.0),
    "burlywood": (222, 184, 135, 1.0),
    "cadetblue": (95, 158, 160, 1.0),
    "chartreuse": (127, 255, 0, 1.0),
    "chocolate": (210, 105, 30, 1.0),
    "coral": (255, 127, 80, 1.0),
    "cornflowerblue": (100, 149, 237, 1.0),
    "cornsilk": (255, 248, 220, 1.0),
    "crimson": (220, 20, 60, 1.0),
    "cyan": (0, 255, 255, 1.0),
    "darkblue": (0, 0, 139, 1.0),
    "darkcyan": (0, 139, 139, 1.0),
    "darkgoldenrod": (184, 134, 11, 1.0),
    "darkgray": (169, 169, 169, 1.0),
    "darkgrey": (169, 169, 169, 1.0),
    "darkgreen": (0, 100, 0, 1.0),
    "darkkhaki": (189, 183, 107, 1.0),
    "darkmagenta": (139, 0, 139, 1.0),
    "darkolivegreen": (85, 107, 47, 1.0),
    "darkorange": (255, 140, 0, 1.0),
    "darkorchid": (153, 50, 204, 1.0),
    "darkred": (139, 0, 0, 1.0),
    "darksalmon": (233, 150, 122, 1.0),
    "darkseagreen": (143, 188, 143, 1.0),
    "darkslateblue": (72, 61, 139, 1.0),
    "darkslategray": (47, 79, 79, 1.0),
    "darkslategrey": (47, 79, 79, 1.0),
    "darkturquoise": (0, 206, 209, 1.0),
    "darkviolet": (148, 0, 211, 1.0),
    "deeppink": (255, 20, 147, 1.0),
    "deepskyblue": (0, 191, 255, 1.0),
    "dimgray": (105, 105, 105, 1.0),
    "dimgrey": (105, 105, 105, 1.0),
    "dodgerblue": (30, 144, 255, 1.0),
    "firebrick": (178, 34, 34, 1.0),
    "floralwhite": (255, 250, 240, 1.0),
    "forestgreen": (34, 139, 34, 1.0),
    "fuchsia": (255, 0, 255, 1.0),
    "gainsboro": (220, 220, 220, 1.0),
    "ghostwhite": (248, 248, 255, 1.0),
    "gold": (255, 215, 0, 1.0),
    "goldenrod": (218, 165, 32, 1.0),
    "gray": (128, 128, 128, 1.0),
    "grey": (128, 128, 128, 1.0),
    "green": (0, 128, 0, 1.0),
    "greenyellow": (173, 255, 47, 1.0),
    "honeydew": (240, 255, 240, 1.0),
    "hotpink": (255, 105, 180, 1.0),
    "indianred": (205, 92, 92, 1.0),
    "indigo": (75, 0, 130, 1.0),
    "ivory": (255, 255, 240, 1.0),
    "khaki": (240, 230, 140, 1.0),
    "lavender": (230, 230, 250, 1.0),
    "lavenderblush": (255, 240, 245, 1.0),
    "lawngreen": (124, 252, 0, 1.0),
    "lemonchiffon": (255, 250, 205, 1.0),
    "lightblue": (173, 216, 230, 1.0),
    "lightcoral": (240, 128, 128, 1.0),
    "lightcyan": (224, 255, 255, 1.0),
    "lightgoldenrodyellow": (250, 250, 210, 1.0),
    "lightgray": (211, 211, 211, 1.0),
    "lightgrey": (211, 211, 211, 1.0),
    "lightgreen": (144, 238, 144, 1.0),
    "lightpink": (255, 182, 193, 1.0),
    "lightsalmon": (255, 160, 122, 1.0),
    "lightseagreen": (32, 178, 170, 1.0),
    "lightskyblue": (135, 206, 250, 1.0),
    "lightslategray": (119, 136, 153, 1.0),
    "lightslategrey": (119, 136, 153, 1.0),
    "lightsteelblue": (176, 196, 222, 1.0),
    "lightyellow": (255, 255, 224, 1.0),
    "lime": (0, 255, 0, 1.0),
    "limegreen": (50, 205, 50, 1.0),
    "linen": (250, 240, 230, 1.0),
    "magenta": (255, 0, 255, 1.0),
    "maroon": (128, 0, 0, 1.0),
    "mediumaquamarine": (102, 205, 170, 1.0),
    "mediumblue": (0, 0, 205, 1.0),
    "mediumorchid": (186, 85, 211, 1.0),
    "mediumpurple": (147, 112, 219, 1.0),
    "mediumseagreen": (60, 179, 113, 1.0),
    "mediumslateblue": (123, 104, 238, 1.0),
    "mediumspringgreen": (0, 250, 154, 1.0),
    "mediumturquoise": (72, 209, 204, 1.0),
    "mediumvioletred": (199, 21, 133, 1.0),
    "midnightblue": (25, 25, 112, 1.0),
    "mintcream": (245, 255, 250, 1.0),
    "mistyrose": (255, 228, 225, 1.0),
    "moccasin": (255, 228, 181, 1.0),
    "navajowhite": (255, 222, 173, 1.0),
    "navy": (0, 0, 128, 1.0),
    "oldlace": (253, 245, 230, 1.0),
    "olive": (128, 128, 0, 1.0),
    "olivedrab": (107, 142, 35, 1.0),
    "orange": (255, 165, 0, 1.0),
    "orangered": (255, 69, 0, 1.0),
    "orchid": (218, 112, 214, 1.0),
    "palegoldenrod": (238, 232, 170, 1.0),
    "palegreen": (152, 251, 152, 1.0),
    "paleturquoise": (175, 238, 238, 1.0),
    "palevioletred": (219, 112, 147, 1.0),
    "papayawhip": (255, 239, 213, 1.0),
    "peachpuff": (255, 218, 185, 1.0),
    "peru": (205, 133, 63, 1.0),
    "pink": (255, 192, 203, 1.0),
    "plum": (221, 160, 221, 1.0),
    "powderblue": (176, 224, 230, 1.0),
    "purple": (128, 0, 128, 1.0),
    "red": (255, 0, 0, 1.0),
    "rosybrown": (188, 143, 143, 1.0),
    "royalblue": (65, 105, 225, 1.0),
    "saddlebrown": (139, 69, 19, 1.0),
    "salmon": (250, 128, 114, 1.0),
    "sandybrown": (244, 164, 96, 1.0),
    "seagreen": (46, 139, 87, 1.0),
    "seashell": (255, 245, 238, 1.0),
    "sienna": (160, 82, 45, 1.0),
    "silver": (192, 192, 192, 1.0),
    "skyblue": (135, 206, 235, 1.0),
    "slateblue": (106, 90, 205, 1.0),
    "slategray": (112, 128, 144, 1.0),
    "slategrey": (112, 128, 144, 1.0),
    "snow": (255, 250, 250, 1.0),
    "springgreen": (0, 255, 127, 1.0),
    "steelblue": (70, 130, 180, 1.0),
    "tan": (210, 180, 140, 1.0),
    "teal": (0, 128, 128, 1.0),
    "thistle": (216, 191, 216, 1.0),
    "tomato": (255, 99, 71, 1.0),
    "turquoise": (64, 224, 208, 1.0),
    "violet": (238, 130, 238, 1.0),
    "wheat": (245, 222, 179, 1.0),
    "white": (255, 255, 255, 1.0),
    "whitesmoke": (245, 245, 245, 1.0),
    "yellow": (255, 255, 0, 1.0),
    "yellowgreen": (154, 205, 50, 1.0),
}


def parse_color(hex_str: str | None, opacity: float | str | None = None) -> str:
    """Convert vMix WPF color (hex #AARRGGBB, named, or scRGB) to CSS/SVG rgb/rgba string."""
    if not hex_str:
        return "none"
    s = str(hex_str).strip()
    if not s or s.lower() == "none":
        return "none"

    op_mult = 1.0
    if opacity is not None:
        try:
            op_mult = max(0.0, min(1.0, float(opacity)))
        except (ValueError, TypeError):
            op_mult = 1.0

    low = s.lower()

    # 1. Named WPF colors
    if low in WPF_NAMED_COLORS:
        r, g, b, a = WPF_NAMED_COLORS[low]
        net_a = a * op_mult
        if net_a <= 0.001:
            return "rgba(0,0,0,0)"
        if net_a >= 0.999:
            return f"rgb({r},{g},{b})"
        return f"rgba({r},{g},{b},{net_a:.3f})"

    # 2. scRGB format: sc#A,R,G,B or sc#R,G,B
    if low.startswith("sc#"):
        try:
            parts = [float(p.strip()) for p in s[3:].split(",") if p.strip()]
            if len(parts) == 4:
                a, r, g, b = parts
            elif len(parts) == 3:
                a, r, g, b = 1.0, parts[0], parts[1], parts[2]
            else:
                return "none"
            net_a = max(0.0, min(1.0, a)) * op_mult
            ir = int(round(max(0.0, min(1.0, r)) * 255))
            ig = int(round(max(0.0, min(1.0, g)) * 255))
            ib = int(round(max(0.0, min(1.0, b)) * 255))
            if net_a >= 0.999:
                return f"rgb({ir},{ig},{ib})"
            return f"rgba({ir},{ig},{ib},{net_a:.3f})"
        except Exception:
            pass

    # 3. rgb(...) or rgba(...) string
    if low.startswith("rgb"):
        if op_mult < 0.999 and "rgba" not in low:
            m = re.match(r"rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)", low)
            if m:
                return f"rgba({m.group(1)},{m.group(2)},{m.group(3)},{op_mult:.3f})"
        return s

    # 4. Hex string (#AARRGGBB, #RRGGBB, #RGB, #ARGB)
    h = s[1:] if s.startswith("#") else s
    h = h.strip()
    try:
        # WPF 8-digit hex: #AARRGGBB (Alpha is first 2 hex digits)
        if len(h) == 8:
            a = (int(h[0:2], 16) / 255.0) * op_mult
            r = int(h[2:4], 16)
            g = int(h[4:6], 16)
            b = int(h[6:8], 16)
            if a >= 0.999:
                return f"rgb({r},{g},{b})"
            return f"rgba({r},{g},{b},{a:.3f})"
        # 6-digit hex: #RRGGBB
        elif len(h) == 6:
            r = int(h[0:2], 16)
            g = int(h[2:4], 16)
            b = int(h[4:6], 16)
            if op_mult < 0.999:
                return f"rgba({r},{g},{b},{op_mult:.3f})"
            return f"rgb({r},{g},{b})"
        # 3-digit hex: #RGB
        elif len(h) == 3:
            r = int(h[0] * 2, 16)
            g = int(h[1] * 2, 16)
            b = int(h[2] * 2, 16)
            if op_mult < 0.999:
                return f"rgba({r},{g},{b},{op_mult:.3f})"
            return f"rgb({r},{g},{b})"
        # 4-digit hex: #ARGB (WPF)
        elif len(h) == 4:
            a = (int(h[0] * 2, 16) / 255.0) * op_mult
            r = int(h[1] * 2, 16)
            g = int(h[2] * 2, 16)
            b = int(h[3] * 2, 16)
            if a >= 0.999:
                return f"rgb({r},{g},{b})"
            return f"rgba({r},{g},{b},{a:.3f})"
    except Exception:
        pass

    return "none"


def to_web_hex(val: str | None, fallback: str = "#FFFFFF") -> str:
    """Convert any WPF, rgb, rgba, or named color into a 7-character #RRGGBB hex code for HTML inputs."""
    if not val:
        return fallback
    s = str(val).strip()
    if not s or s.lower() in ("none", "transparent"):
        return fallback

    low = s.lower()
    if low in WPF_NAMED_COLORS:
        r, g, b, _ = WPF_NAMED_COLORS[low]
        return f"#{r:02X}{g:02X}{b:02X}"

    m = re.match(r"rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)", low)
    if m:
        r = int(m.group(1))
        g = int(m.group(2))
        b = int(m.group(3))
        return f"#{r:02X}{g:02X}{b:02X}"

    h = s[1:] if s.startswith("#") else s
    h = h.strip()
    try:
        # WPF 8-digit #AARRGGBB
        if len(h) == 8:
            r = int(h[2:4], 16)
            g = int(h[4:6], 16)
            b = int(h[6:8], 16)
            return f"#{r:02X}{g:02X}{b:02X}"
        elif len(h) == 6:
            return f"#{h.upper()}"
        elif len(h) == 3:
            r = int(h[0] * 2, 16)
            g = int(h[1] * 2, 16)
            b = int(h[2] * 2, 16)
            return f"#{r:02X}{g:02X}{b:02X}"
        elif len(h) == 4:
            r = int(h[1] * 2, 16)
            g = int(h[2] * 2, 16)
            b = int(h[3] * 2, 16)
            return f"#{r:02X}{g:02X}{b:02X}"
    except Exception:
        pass
    return fallback


def resolve_font_stack(font_name: str | None) -> str:
    """Map any broadcast font name (Gotham, Bebas, Century Gothic, etc.) to a resilient CSS font stack."""
    if not font_name or not str(font_name).strip() or str(font_name).strip().lower() in ("none", "null"):
        return "Arial, Helvetica, sans-serif"
    f = str(font_name).strip().strip("'\"")
    f_lower = f.lower()

    if f_lower in ("arial", "arial standard", "default"):
        return "Arial, Helvetica, sans-serif"
    if f_lower in ("gotham", "gotham bold", "gotham-bold", "gotham medium", "gotham light"):
        return f"'{f}', 'Montserrat', 'Proxima Nova', 'Segoe UI', sans-serif"
    if f_lower in ("bebas", "bebas neue", "bebasneue"):
        return "'Bebas Neue', 'Bebas', 'Impact', 'Arial Black', sans-serif"
    if f_lower in ("century gothic", "centurygothic"):
        return f"'{f}', 'Montserrat', 'Tw Cen MT', 'Segoe UI', sans-serif"
    if f_lower in ("montserrat",):
        return "'Montserrat', 'Gotham', 'Segoe UI', sans-serif"
    if f_lower in ("oswald",):
        return "'Oswald', 'Bebas Neue', 'Arial Narrow', sans-serif"
    if f_lower in ("anton",):
        return "'Anton', 'Impact', 'Arial Black', sans-serif"
    if f_lower in ("barlow condensed", "barlowcondensed"):
        return "'Barlow Condensed', 'Oswald', 'Arial Narrow', sans-serif"
    if f_lower in ("barlow",):
        return "'Barlow', 'Segoe UI', sans-serif"
    if f_lower in ("teko",):
        return "'Teko', 'Oswald', 'Impact', sans-serif"
    if f_lower in ("poppins",):
        return "'Poppins', 'Segoe UI', sans-serif"
    if f_lower in ("inter",):
        return "'Inter', -apple-system, 'Segoe UI', sans-serif"
    if f_lower in ("roboto", "roboto condensed"):
        return f"'{f}', 'Segoe UI', Arial, sans-serif"
    if f_lower in ("open sans", "opensans"):
        return "'Open Sans', 'Segoe UI', sans-serif"
    if f_lower in ("titillium web", "titilliumweb"):
        return "'Titillium Web', 'Segoe UI', sans-serif"
    if f_lower in ("playfair display", "playfair"):
        return "'Playfair Display', Georgia, 'Times New Roman', serif"
    if f_lower in ("jetbrains mono", "roboto mono", "consolas", "courier new"):
        return f"'{f}', 'Consolas', 'Courier New', monospace"

    return f"'{f}', Arial, Helvetica, sans-serif"


GOOGLE_FONTS_SVG_STYLE = """
<style type="text/css">
@import url('https://fonts.googleapis.com/css2?family=Anton&amp;family=Archivo+Black&amp;family=Barlow+Condensed:wght@600;700;800&amp;family=Barlow:wght@400;600;700&amp;family=Bebas+Neue&amp;family=Fira+Sans:wght@400;600;700&amp;family=Inter:wght@400;600;700;800&amp;family=JetBrains+Mono:wght@400;700&amp;family=Montserrat:ital,wght@0,400;0,600;0,700;0,800;1,400;1,700&amp;family=Open+Sans:wght@400;600;700&amp;family=Oswald:wght@500;600;700&amp;family=Outfit:wght@400;600;700&amp;family=Playfair+Display:ital,wght@0,600;0,700;1,600&amp;family=Poppins:wght@400;600;700&amp;family=Roboto+Condensed:wght@400;700&amp;family=Roboto+Mono:wght@400;700&amp;family=Roboto:wght@400;500;700&amp;family=Teko:wght@600;700&amp;family=Titillium+Web:wght@600;700&amp;display=swap');
text { text-rendering: geometricPrecision; -webkit-font-smoothing: antialiased; }
</style>
"""


def parse_coords(val: str | None, default: tuple[float, float] = (0.0, 0.0)) -> tuple[float, float]:
    """Parse comma-separated X,Y or X,Y,Z coordinates."""
    if not val:
        return default
    try:
        parts = [float(p.strip()) for p in val.split(",") if p.strip()]
        if len(parts) >= 2:
            return (parts[0], parts[1])
    except Exception:
        pass
    return default


def get_brush(elem: ET.Element, brush_tag_name: str, defs_list: list[str], grad_counter: list[int]) -> str:
    """Extract SVG fill/stroke value (color string or url(#grad_id)) from a Brush element."""
    container = elem.find(brush_tag_name)
    if container is None:
        container = elem
    brush = container.find("Brush")
    if brush is None:
        return "none"
    b_type = brush.attrib.get("Type")
    if b_type == "Transparent":
        return "rgba(0,0,0,0)"

    opacity = brush.attrib.get("Opacity")

    if b_type == "LinearGradient":
        sp = parse_coords(brush.attrib.get("StartPoint"), (0.5, 0.0))
        ep = parse_coords(brush.attrib.get("EndPoint"), (0.5, 1.0))
        stops_elem = brush.find("Brush.Stops")
        stops = []
        if stops_elem is not None:
            raw_stops = stops_elem.findall("GradientStop")
            for i, st in enumerate(raw_stops):
                pos = st.attrib.get("Position")
                if pos is None:
                    pos = 0.0 if i == 0 else 1.0
                else:
                    try:
                        pos = float(pos)
                    except ValueError:
                        pos = 0.0
                col = parse_color(st.attrib.get("Color", "#FFFFFFFF"), opacity)
                stops.append(f'<stop offset="{pos*100:.1f}%" stop-color="{col}"/>')
        grad_id = f"cv_grad_{grad_counter[0]}"
        grad_counter[0] += 1
        defs_list.append(
            f'<linearGradient id="{grad_id}" x1="{sp[0]*100:.1f}%" y1="{sp[1]*100:.1f}%" x2="{ep[0]*100:.1f}%" y2="{ep[1]*100:.1f}%">{" ".join(stops)}</linearGradient>'
        )
        return f"url(#{grad_id})"

    if b_type == "RadialGradient":
        cp = parse_coords(brush.attrib.get("Center"), (0.5, 0.5))
        rad = parse_coords(brush.attrib.get("Radius"), (0.5, 0.5))
        stops_elem = brush.find("Brush.Stops")
        stops = []
        if stops_elem is not None:
            raw_stops = stops_elem.findall("GradientStop")
            for i, st in enumerate(raw_stops):
                pos = st.attrib.get("Position")
                pos_val = float(pos) if pos is not None else (0.0 if i == 0 else 1.0)
                col = parse_color(st.attrib.get("Color", "#FFFFFFFF"), opacity)
                stops.append(f'<stop offset="{pos_val*100:.1f}%" stop-color="{col}"/>')
        grad_id = f"cv_rad_{grad_counter[0]}"
        grad_counter[0] += 1
        defs_list.append(
            f'<radialGradient id="{grad_id}" cx="{cp[0]*100:.1f}%" cy="{cp[1]*100:.1f}%" r="{rad[0]*100:.1f}%">{" ".join(stops)}</radialGradient>'
        )
        return f"url(#{grad_id})"

    color = brush.attrib.get("Color")
    return parse_color(color, opacity) if color else "none"


def is_gtzip(file_path: Path) -> bool:
    """Check if the given file is a valid vMix GTZIP archive."""
    if not file_path.is_file():
        return False
    try:
        with zipfile.ZipFile(file_path, "r") as z:
            names = z.namelist()
            return "document.xml" in names
    except Exception:
        return False


def extract_gtzip_text_elements(file_path: Path) -> list[dict]:
    """Extract all editable TextBlock & Ticker elements from document.xml inside a GTZIP file with full styling."""
    if not file_path.is_file():
        return []
    try:
        with zipfile.ZipFile(file_path, "r") as z:
            if "document.xml" not in z.namelist():
                return []
            raw = z.read("document.xml").decode("utf-8", errors="ignore")
            raw = re.sub(r"^\s*<\?xml[^>]*\?>", "", raw)
            root = ET.fromstring(raw)
            texts = []
            seen = set()

            for elem in root.iter():
                if elem.tag not in ("TextBlock", "Ticker"):
                    continue
                if str(elem.attrib.get("Visible", "True")).strip().lower() in ("false", "0"):
                    continue
                if str(elem.attrib.get("Visibility", "Visible")).strip().lower() in ("hidden", "collapsed"):
                    continue
                name = elem.attrib.get("Name") or elem.tag
                if name in seen:
                    continue
                seen.add(name)

                val = elem.attrib.get("Text") or ""
                if not val and elem.tag == "Ticker":
                    tmpl = elem.find("Ticker.Template")
                    if tmpl is not None:
                        inner_tb = tmpl.find("TextBlock")
                        if inner_tb is not None:
                            val = inner_tb.attrib.get("Text") or ""

                font = elem.attrib.get("FontFamily") or "Arial"
                font_stack = resolve_font_stack(font)

                raw_size = elem.attrib.get("FontSize", "48")
                try:
                    size = float(raw_size) if raw_size and raw_size != "None" else 48.0
                except (ValueError, TypeError):
                    size = 48.0

                # Extract fill / text color
                fill_color_hex = "#FFFFFF"
                fill_raw = ""
                is_gradient = False
                gradient_stops = []
                fill_elem = elem.find(f"{elem.tag}.Fill") or elem.find("TextBlock.Fill")
                if fill_elem is not None:
                    brush = fill_elem.find("Brush")
                    if brush is not None:
                        b_type = brush.attrib.get("Type")
                        if b_type in ("LinearGradient", "RadialGradient"):
                            is_gradient = True
                            stops_elem = brush.find("Brush.Stops")
                            if stops_elem is not None:
                                for st in stops_elem.findall("GradientStop"):
                                    c = st.attrib.get("Color")
                                    if c:
                                        gradient_stops.append(to_web_hex(c))
                            if gradient_stops:
                                fill_color_hex = gradient_stops[0]
                                fill_raw = b_type
                            else:
                                fill_raw = brush.attrib.get("Color") or ""
                                fill_color_hex = to_web_hex(fill_raw, "#FFFFFF")
                        else:
                            fill_raw = brush.attrib.get("Color") or ""
                            fill_color_hex = to_web_hex(fill_raw, "#FFFFFF")

                # Extract stroke / outline color
                stroke_color_hex = "#000000"
                stroke_raw = ""
                stroke_w = 0.0
                stroke_elem = elem.find(f"{elem.tag}.Stroke") or elem.find("TextBlock.Stroke")
                if stroke_elem is not None:
                    brush = stroke_elem.find("Brush")
                    if brush is not None:
                        stroke_raw = brush.attrib.get("Color") or ""
                        stroke_color_hex = to_web_hex(stroke_raw, "#000000")
                raw_st_w = elem.attrib.get("StrokeThickness", "0")
                try:
                    stroke_w = float(raw_st_w) if raw_st_w and raw_st_w != "None" else 0.0
                except (ValueError, TypeError):
                    stroke_w = 0.0

                bold = elem.attrib.get("FontWeight", "").lower() in ("bold", "black", "heavy", "extrabold", "semibold")
                italic = elem.attrib.get("FontStyle", "").lower() == "italic"
                align = elem.attrib.get("TextAlign", "Left")
                valign = elem.attrib.get("VerticalAlign", "Center")
                uppercase = elem.attrib.get("TextEffect", "").lower() == "uppercase"

                loc = parse_coords(elem.attrib.get("Location"), (0.0, 0.0))
                dim = parse_coords(elem.attrib.get("Dimensions"), (0.0, 0.0))

                texts.append({
                    "name": name,
                    "default": val,
                    "value": val,
                    "font": font,
                    "font_stack": font_stack,
                    "size": size,
                    "color": fill_color_hex,
                    "raw_color": fill_raw,
                    "is_gradient": is_gradient,
                    "gradient_stops": gradient_stops,
                    "stroke_color": stroke_color_hex,
                    "stroke_width": stroke_w,
                    "bold": bold,
                    "italic": italic,
                    "align": align,
                    "valign": valign,
                    "uppercase": uppercase,
                    "location": [loc[0], loc[1]],
                    "dimensions": [dim[0], dim[1]],
                })
            return texts
    except Exception as e:
        log.warning("Failed to extract text elements from %s: %s", file_path, e)
        return []


def get_gtzip_thumbnail(file_path: Path) -> bytes | None:
    """Extract embedded thumbnail from GTZIP or return image bytes directly."""
    if not file_path.is_file():
        return None
    ext = file_path.suffix.lower()
    if ext in (".png", ".jpg", ".jpeg", ".webp"):
        try:
            return file_path.read_bytes()
        except Exception:
            return None
    try:
        with zipfile.ZipFile(file_path, "r") as z:
            if "thumbnail.png" in z.namelist():
                return z.read("thumbnail.png")
    except Exception:
        pass
    return None


def generate_sample_template_svg(title: str, category: str = "Title") -> str:
    """Generate a high-quality 16:9 sample template SVG preview."""
    safe_title = html.escape(str(title).strip())[:25]
    safe_cat = html.escape(str(category).strip())[:20]
    combo = (str(title) + " " + str(category)).lower()
    is_scoreboard = any(w in combo for w in ("score", "match", "game", "vs"))
    is_social = any(w in combo for w in ("social", "chat", "tweet", "message"))

    if is_scoreboard:
        graphic = """
        <rect x="24" y="28" width="272" height="38" rx="5" fill="#0f172a" stroke="#2563eb" stroke-width="1.5"/>
        <rect x="24" y="28" width="80" height="38" rx="5" fill="#1e293b"/>
        <text x="64" y="52" font-family="Arial, Helvetica, sans-serif" font-size="12" font-weight="bold" fill="#38bdf8" text-anchor="middle">HOME</text>
        <text x="135" y="53" font-family="Arial, Helvetica, sans-serif" font-size="15" font-weight="bold" fill="#fbbf24" text-anchor="middle">0 - 0</text>
        <rect x="216" y="28" width="80" height="38" rx="5" fill="#1e293b"/>
        <text x="256" y="52" font-family="Arial, Helvetica, sans-serif" font-size="12" font-weight="bold" fill="#f87171" text-anchor="middle">AWAY</text>
        """
    elif is_social:
        graphic = """
        <rect x="24" y="96" width="272" height="58" rx="6" fill="#0f172a" stroke="#0ea5e9" stroke-width="1.5"/>
        <circle cx="52" cy="125" r="14" fill="#0ea5e9"/>
        <rect x="76" y="112" width="100" height="10" rx="3" fill="#ffffff"/>
        <rect x="76" y="128" width="180" height="8" rx="2" fill="#94a3b8"/>
        """
    else:
        graphic = f"""
        <rect x="24" y="98" width="220" height="34" rx="4" fill="#2563eb"/>
        <rect x="24" y="136" width="150" height="22" rx="3" fill="#0f172a" stroke="#3b82f6" stroke-width="1"/>
        <text x="36" y="121" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="bold" fill="#ffffff">{safe_title}</text>
        <text x="36" y="152" font-family="Arial, Helvetica, sans-serif" font-size="10" font-weight="bold" fill="#93c5fd">{safe_cat}</text>
        """

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="100%" height="100%">
    <defs>
        <linearGradient id="sample_bg" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#0b1120"/>
            <stop offset="100%" stop-color="#030712"/>
        </linearGradient>
    </defs>
    <rect width="320" height="180" fill="url(#sample_bg)"/>
    <line x1="0" y1="90" x2="320" y2="90" stroke="rgba(255,255,255,0.03)" stroke-dasharray="4 4"/>
    <line x1="160" y1="0" x2="160" y2="180" stroke="rgba(255,255,255,0.03)" stroke-dasharray="4 4"/>
    {graphic}
</svg>"""


def render_custom_text_svg(item: dict, comp_w: float = 1920.0, comp_h: float = 1080.0) -> str:
    """Render a custom text layer into an SVG element with styling and optional background box."""
    if not item or not item.get("visible", True):
        return ""
    text = html.escape(str(item.get("text", "")).strip())
    if not text:
        return ""

    if item.get("uppercase"):
        text = text.upper()

    font = item.get("font") or item.get("font_family") or "Arial"
    font_stack = resolve_font_stack(font)
    raw_size = item.get("size") or item.get("font_size", 42)
    try:
        size = max(8.0, min(300.0, float(raw_size)))
    except (ValueError, TypeError):
        size = 42.0

    weight = "bold" if item.get("weight") == "bold" or item.get("bold") else "normal"
    style = "italic" if item.get("style") == "italic" or item.get("italic") else "normal"
    raw_color = item.get("color") or "#FFFFFF"
    color = parse_color(raw_color) if not raw_color.startswith("#") else raw_color
    raw_stroke = item.get("stroke") or item.get("stroke_color") or "none"
    stroke = parse_color(raw_stroke) if raw_stroke and not raw_stroke.startswith("#") else raw_stroke
    try:
        stroke_w = float(item.get("stroke_width", 0))
    except (ValueError, TypeError):
        stroke_w = 0.0

    # Coordinates: percentages (<= 100) or absolute px
    try:
        rx = float(item.get("x", 50))
    except (ValueError, TypeError):
        rx = 50.0
    try:
        ry = float(item.get("y", 90))
    except (ValueError, TypeError):
        ry = 90.0

    x = (rx / 100.0) * comp_w if rx <= 100.0 else rx
    y = (ry / 100.0) * comp_h if ry <= 100.0 else ry

    align = str(item.get("align", "center")).lower()
    if align in ("center", "middle"):
        anchor = "middle"
    elif align in ("right", "end"):
        anchor = "end"
    else:
        anchor = "start"

    stroke_attr = f' stroke="{stroke}" stroke-width="{stroke_w}"' if stroke and stroke != "none" and stroke_w > 0 else ""
    shadow_filter = ' filter="url(#cv_shadow)"' if item.get("shadow") else ""

    bg_color = item.get("bg_color")
    bg_rect = ""
    if bg_color and bg_color != "none":
        bg_col = parse_color(bg_color) if not bg_color.startswith("#") else bg_color
        bg_pad = float(item.get("bg_padding", 10))
        bg_rad = float(item.get("bg_radius", 6))
        est_w = len(text) * size * 0.60 + bg_pad * 2
        est_h = size * 1.35 + bg_pad * 2
        if anchor == "middle":
            bx = x - est_w / 2
        elif anchor == "end":
            bx = x - est_w + bg_pad
        else:
            bx = x - bg_pad
        by = y - est_h / 2
        bg_rect = f'<rect x="{bx:.1f}" y="{by:.1f}" width="{est_w:.1f}" height="{est_h:.1f}" rx="{bg_rad}" fill="{bg_col}"/>'

    elem_id = html.escape(str(item.get("id", "custom_txt")))
    text_elem = (
        f'<text x="{x:.1f}" y="{y:.1f}" font-family="{font_stack}" '
        f'font-size="{size:.1f}px" font-weight="{weight}" font-style="{style}" fill="{color}"{stroke_attr}'
        f' text-anchor="{anchor}" dominant-baseline="central"{shadow_filter}>{text}</text>'
    )
    return f'<g class="cv-text-elem" data-id="{elem_id}">\n  {bg_rect}\n  {text_elem}\n</g>'


def gtzip_to_svg(
    file_path: Path,
    text_overrides: dict | None = None,
    element_styles: dict | None = None,
    custom_texts: list[dict] | None = None,
) -> str:
    """Convert a GTZIP file into an interactive, self-contained SVG document."""
    if text_overrides is None:
        text_overrides = {}
    if element_styles is None:
        element_styles = {}
    if custom_texts is None:
        custom_texts = []

    with zipfile.ZipFile(file_path, "r") as z:
        raw = z.read("document.xml").decode("utf-8", errors="ignore")
        raw = re.sub(r"^\s*<\?xml[^>]*\?>", "", raw)
        root = ET.fromstring(raw)

        comp_w = float(root.attrib.get("Width", "1920"))
        comp_h = float(root.attrib.get("Height", "1080"))

        # Map resources from resources.xml to GUID entries in the zip
        res_map = {}
        if "resources.xml" in z.namelist():
            try:
                r_raw = z.read("resources.xml").decode("utf-8", errors="ignore")
                r_root = ET.fromstring(r_raw)
                for res in r_root.iter("resource"):
                    fname = res.attrib.get("filename")
                    src = res.find("source")
                    if src is not None and src.attrib.get("guid"):
                        res_map[fname] = src.attrib.get("guid")
            except Exception as e:
                log.debug("Could not parse resources.xml: %s", e)

        # Convert embedded bitmap images to base64 Data URIs
        img_data_uris = {}
        for entry in z.namelist():
            # Skip xml documents
            if entry in ("document.xml", "resources.xml", "[Content_Types].xml", "thumbnail.png"):
                continue
            try:
                data = z.read(entry)
                mime = "image/png"
                if data[:3] == b"GIF":
                    mime = "image/gif"
                elif data[:2] == b"\xff\xd8":
                    mime = "image/jpeg"
                elif data[:8] == b"\x89PNG\r\n\x1a\n":
                    mime = "image/png"
                b64 = base64.b64encode(data).decode("ascii")
                data_uri = f"data:{mime};base64,{b64}"
                img_data_uris[entry] = data_uri
            except Exception:
                pass

        defs = [GOOGLE_FONTS_SVG_STYLE]
        grad_counter = [1]

        def render_element(elem: ET.Element) -> str:
            # Respect explicit GT title visibility settings
            vis = elem.attrib.get("Visible", "True")
            if str(vis).strip().lower() in ("false", "0"):
                return ""
            visibility = elem.attrib.get("Visibility", "Visible")
            if str(visibility).strip().lower() in ("hidden", "collapsed"):
                return ""
            op_check = elem.attrib.get("Opacity")
            if op_check is not None:
                try:
                    if float(op_check) <= 0.0:
                        return ""
                except ValueError:
                    pass

            tag = elem.tag
            loc = parse_coords(elem.attrib.get("Location"), (0.0, 0.0))
            dim = parse_coords(elem.attrib.get("Dimensions"), (0.0, 0.0))
            opacity = elem.attrib.get("Opacity")
            opacity_attr = f' opacity="{opacity}"' if opacity else ""

            transform_attr = ""
            effects = elem.find(f"{tag}.Effects")
            if effects is not None:
                eff = effects.find("Effect")
                if eff is not None and eff.attrib.get("Type") == "Skew":
                    angle = parse_coords(eff.attrib.get("Angle"), (0.0, 0.0))
                    if angle[0]:
                        transform_attr = f' transform="skewX({angle[0]})"'

            # Support Crop / Masking ranges
            clip_attr = ""
            crop_elem = elem.find(f"{tag}.Crop")
            if crop_elem is not None:
                c = crop_elem.find("Crop")
                if c is not None and c.attrib.get("Range"):
                    range_coords = parse_coords(c.attrib.get("Range"), (0.0, 0.0, 1.0, 1.0))
                    if len(range_coords) >= 4:
                        rx1, ry1, rx2, ry2 = range_coords[:4]
                        cx = loc[0] + rx1 * dim[0]
                        cy = loc[1] + ry1 * dim[1]
                        cw = (rx2 - rx1) * dim[0]
                        ch = (ry2 - ry1) * dim[1]
                        clip_id = f"cv_clip_{grad_counter[0]}"
                        grad_counter[0] += 1
                        defs.append(f'<clipPath id="{clip_id}"><rect x="{cx:.1f}" y="{cy:.1f}" width="{cw:.1f}" height="{ch:.1f}"/></clipPath>')
                        clip_attr = f' clip-path="url(#{clip_id})"'

            if tag == "Rectangle":
                fill = get_brush(elem, "Rectangle.Fill", defs, grad_counter)
                stroke = get_brush(elem, "Rectangle.Stroke", defs, grad_counter)
                st_w = elem.attrib.get("StrokeThickness", "1") if stroke != "none" else "0"
                rad = parse_coords(elem.attrib.get("Radius"), (0.0, 0.0))
                rx_attr = f' rx="{rad[0]}" ry="{rad[1]}"' if rad[0] else ""
                return f'<rect x="{loc[0]}" y="{loc[1]}" width="{dim[0]}" height="{dim[1]}"{rx_attr} fill="{fill}" stroke="{stroke}" stroke-width="{st_w}"{opacity_attr}{transform_attr}{clip_attr}/>'

            elif tag == "Ellipse":
                fill = get_brush(elem, "Ellipse.Fill", defs, grad_counter)
                stroke = get_brush(elem, "Ellipse.Stroke", defs, grad_counter)
                st_w = elem.attrib.get("StrokeThickness", "1") if stroke != "none" else "0"
                cx = loc[0] + dim[0] / 2
                cy = loc[1] + dim[1] / 2
                rx = dim[0] / 2
                ry = dim[1] / 2
                return f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{fill}" stroke="{stroke}" stroke-width="{st_w}"{opacity_attr}{transform_attr}{clip_attr}/>'

            elif tag in ("Triangle", "RightTriangle"):
                fill = get_brush(elem, f"{tag}.Fill", defs, grad_counter)
                stroke = get_brush(elem, f"{tag}.Stroke", defs, grad_counter)
                st_w = elem.attrib.get("StrokeThickness", "1") if stroke != "none" else "0"
                x, y, w, h = loc[0], loc[1], dim[0], dim[1]
                if tag == "RightTriangle":
                    pts = f"{x},{y} {x+w},{y+h} {x},{y+h}"
                else:
                    pts = f"{x + w/2},{y} {x+w},{y+h} {x},{y+h}"
                return f'<polygon points="{pts}" fill="{fill}" stroke="{stroke}" stroke-width="{st_w}"{opacity_attr}{transform_attr}{clip_attr}/>'

            elif tag == "Image":
                bmp = elem.find("Image.Bitmap")
                src = ""
                if bmp is not None:
                    b_elem = bmp.find("Bitmap")
                    if b_elem is not None:
                        src_ref = b_elem.attrib.get("Source", "")
                        src = img_data_uris.get(src_ref, "")
                        if not src and src_ref in res_map:
                            src = img_data_uris.get(res_map[src_ref], "")
                        if not src and ("\\" in src_ref or "/" in src_ref):
                            # Match by basename if GUID didn't resolve directly
                            bname = src_ref.replace("/", "\\").split("\\")[-1]
                            for k, v in img_data_uris.items():
                                if k.endswith(bname) or (k in res_map and res_map[k].endswith(bname)):
                                    src = v
                                    break
                if src:
                    return f'<image x="{loc[0]}" y="{loc[1]}" width="{dim[0]}" height="{dim[1]}" href="{src}" preserveAspectRatio="none"{opacity_attr}{clip_attr}/>'
                return ""

            elif tag in ("TextBlock", "Ticker"):
                name = elem.attrib.get("Name", "")
                text_val = text_overrides.get(name, elem.attrib.get("Text", ""))
                if text_val is None:
                    text_val = ""

                style = element_styles.get(name, {}) if element_styles else {}
                if not style.get("visible", True):
                    return ""

                if style.get("upper") or style.get("uppercase") or elem.attrib.get("TextEffect") == "Uppercase":
                    text_val = str(text_val).upper()

                fill = style.get("color") or get_brush(elem, f"{tag}.Fill", defs, grad_counter)
                if fill == "none":
                    fill = "rgba(255,255,255,1.0)"
                stroke = style.get("stroke_color") or style.get("stroke") or get_brush(elem, f"{tag}.Stroke", defs, grad_counter)
                raw_st_w = style.get("stroke_width")
                if raw_st_w is not None:
                    st_w = str(raw_st_w)
                else:
                    st_w = elem.attrib.get("StrokeThickness", "0") if stroke != "none" else "0"

                raw_font = style.get("font_family") or style.get("font") or elem.attrib.get("FontFamily", "sans-serif")
                font_fam = resolve_font_stack(raw_font)

                raw_size = style.get("font_size") or style.get("size") or elem.attrib.get("FontSize", "48")
                try:
                    font_size = float(raw_size) if raw_size and raw_size != "None" else 48.0
                except (ValueError, TypeError):
                    font_size = 48.0

                if "bold" in style:
                    font_weight = "bold" if style["bold"] else "normal"
                else:
                    font_weight = "bold" if elem.attrib.get("FontWeight") in ("Bold", "Black", "Heavy", "ExtraBold", "SemiBold") else "normal"

                if "italic" in style:
                    font_style = "italic" if style["italic"] else "normal"
                else:
                    font_style = "italic" if elem.attrib.get("FontStyle") == "Italic" else "normal"

                align = style.get("align") or elem.attrib.get("TextAlign", "Left")
                valign = elem.attrib.get("VerticalAlign", "Center")

                if "x" in style and "y" in style:
                    try:
                        x_val = float(style["x"])
                        y_val = float(style["y"])
                        if 0 <= x_val <= 100 and 0 <= y_val <= 100:
                            x = (x_val / 100.0) * comp_w
                            y = (y_val / 100.0) * comp_h
                        else:
                            x = x_val
                            y = y_val
                    except (ValueError, TypeError):
                        x = loc[0] + float(style.get("x_offset", 0))
                        y = loc[1] + float(style.get("y_offset", 0))
                else:
                    x = loc[0] + float(style.get("x_offset", 0))
                    y = loc[1] + float(style.get("y_offset", 0))
                w = dim[0]
                h = dim[1]

                if align in ("Center", "center", "middle"):
                    tx = x + w / 2
                    anchor = "middle"
                elif align in ("Right", "right", "end"):
                    tx = x + w
                    anchor = "end"
                else:
                    tx = x
                    anchor = "start"

                if valign in ("Center", "center", "middle"):
                    ty = y + h / 2
                    baseline = "central"
                elif valign in ("Bottom", "bottom"):
                    ty = y + h
                    baseline = "alphabetic"
                else:
                    ty = y + font_size * 0.85
                    baseline = "hanging"

                stroke_attr = f' stroke="{stroke}" stroke-width="{st_w}"' if stroke != "none" and float(st_w) > 0 else ""
                shadow_filter = ' filter="url(#cv_shadow)"' if style.get("shadow") else ""
                escaped = html.escape(str(text_val))
                data_name = html.escape(name)

                bg_rect = ""
                bg_color = style.get("bg_color")
                if style.get("bg_box") and bg_color and bg_color != "none":
                    bg_col = parse_color(bg_color) if not bg_color.startswith("#") else bg_color
                    bg_pad = float(style.get("bg_padding", 8))
                    bg_rad = float(style.get("bg_radius", 4))
                    est_w = len(escaped) * font_size * 0.60 + bg_pad * 2
                    est_h = font_size * 1.35 + bg_pad * 2
                    if anchor == "middle":
                        bx = tx - est_w / 2
                    elif anchor == "end":
                        bx = tx - est_w + bg_pad
                    else:
                        bx = tx - bg_pad
                    by = ty - est_h / 2
                    bg_rect = f'<rect x="{bx:.1f}" y="{by:.1f}" width="{est_w:.1f}" height="{est_h:.1f}" rx="{bg_rad}" fill="{bg_col}"/>\n'

                return (
                    f'{bg_rect}<text data-name="{data_name}" x="{tx:.1f}" y="{ty:.1f}" font-family="{font_fam}" '
                    f'font-size="{font_size:.1f}px" font-weight="{font_weight}" font-style="{font_style}" fill="{fill}"{stroke_attr}'
                    f' text-anchor="{anchor}" dominant-baseline="{baseline}"{shadow_filter}{opacity_attr}>{escaped}</text>'
                )

            elif tag == "Ticker":
                tmpl = elem.find("Ticker.Template")
                if tmpl is not None:
                    tb = tmpl.find("TextBlock")
                    if tb is not None:
                        return render_element(tb)
                    return render_container(tmpl)
                return ""

            return ""

        def render_container(container: ET.Element) -> str:
            items = []
            for child in container:
                # Respect explicit visibility settings on container layers and shapes
                vis = child.attrib.get("Visible", "True")
                if str(vis).strip().lower() in ("false", "0"):
                    continue
                visibility = child.attrib.get("Visibility", "Visible")
                if str(visibility).strip().lower() in ("hidden", "collapsed"):
                    continue
                op_check = child.attrib.get("Opacity")
                if op_check is not None:
                    try:
                        if float(op_check) <= 0.0:
                            continue
                    except ValueError:
                        pass

                if child.tag == "Layer":
                    l_loc = parse_coords(child.attrib.get("Location"), (0.0, 0.0))
                    l_op = child.attrib.get("Opacity")
                    op_attr = f' opacity="{l_op}"' if l_op else ""
                    layer_comp = child.find("Layer.Composition")
                    inner_svg = ""
                    if layer_comp is not None:
                        inner_c = layer_comp.find("Composition")
                        if inner_c is not None:
                            inner_svg = render_container(inner_c)
                    layer_name = html.escape(child.attrib.get("Name", "Layer"))
                    items.append(f'<g id="{layer_name}" transform="translate({l_loc[0]}, {l_loc[1]})"{op_attr}>\n{inner_svg}\n</g>')
                elif child.tag in ("Rectangle", "Ellipse", "Triangle", "RightTriangle", "Image", "TextBlock", "Ticker"):
                    s = render_element(child)
                    if s:
                        items.append(s)
                elif child.tag == "Composition":
                    items.append(render_container(child))
            return "\n".join(items)

        body_content = render_container(root)
        custom_svg_items = "\n".join([render_custom_text_svg(ct, comp_w, comp_h) for ct in (custom_texts or []) if ct])

        shadow_def = (
            '<filter id="cv_shadow" x="-30%" y="-30%" width="160%" height="160%">\n'
            '  <feDropShadow dx="2" dy="2" stdDeviation="3" flood-color="#000000" flood-opacity="0.85"/>\n'
            '</filter>'
        )
        all_defs = [shadow_def] + defs
        defs_content = f"<defs>\n{chr(10).join(all_defs)}\n</defs>\n"

        svg = (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {comp_w} {comp_h}" width="100%" height="100%">\n'
            f"{defs_content}{body_content}\n"
            f"{custom_svg_items}\n"
            f"</svg>"
        )
        return svg


def list_vmix_presets(templates_dir: Path | None = None) -> list[dict]:
    """Scan local machine and shared templates directory for overlay templates."""
    presets = []
    seen_paths = set()

    # 1. Scan shared templates directory first (My Templates / Uploaded)
    if templates_dir and templates_dir.is_dir():
        for ext in ("*.gtzip", "*.png", "*.jpg", "*.jpeg", "*.svg", "*.webp"):
            try:
                for p in templates_dir.glob(ext):
                    abs_str = str(p.resolve())
                    if abs_str in seen_paths:
                        continue
                    seen_paths.add(abs_str)
                    name = p.stem.replace("_", " ")
                    presets.append({
                        "id": uuid.uuid5(uuid.NAMESPACE_URL, abs_str).hex[:12],
                        "name": name,
                        "category": "My Templates",
                        "path": abs_str,
                        "filename": p.name,
                    })
            except Exception as e:
                log.debug("Error scanning shared templates in %s: %s", templates_dir, e)

    preset_roots = list(VMIX_PRESET_DIRS)

    # Also check user Documents\vMix if exists
    user_docs = Path(os.path.expanduser(r"~\Documents\vMix\Titles"))
    if user_docs.is_dir():
        preset_roots.append(user_docs)

    for root in preset_roots:
        if not root.is_dir():
            continue
        try:
            for p in root.rglob("*.gtzip"):
                abs_str = str(p.resolve())
                if abs_str in seen_paths:
                    continue
                seen_paths.add(abs_str)
                rel = p.relative_to(root)
                category = rel.parts[0] if len(rel.parts) > 1 else "Custom"
                name = p.stem
                presets.append({
                    "id": uuid.uuid5(uuid.NAMESPACE_URL, abs_str).hex[:12],
                    "name": name,
                    "category": category,
                    "path": abs_str,
                    "filename": p.name,
                })
        except Exception as e:
            log.debug("Error scanning %s for vMix titles: %s", root, e)

    presets.sort(key=lambda x: (0 if x["category"] == "My Templates" else 1, x["category"], x["name"]))
    return presets


def find_preset_by_path(
    path_str: str,
    templates_dir: Path | None = None,
    overlays_dir: Path | None = None,
) -> Path | None:
    """Find a vMix preset or uploaded template safely across shared templates, overlay dirs, and vMix directories."""
    if not path_str or not str(path_str).strip():
        return None
    raw = str(path_str).strip()
    unquoted = urllib.parse.unquote(raw)

    # 1. Direct path check (both raw and unquoted, with slash normalizations)
    for trial in (raw, unquoted, raw.replace("/", "\\"), unquoted.replace("/", "\\")):
        try:
            p = Path(trial).resolve()
            if p.is_file():
                return p
        except Exception:
            pass

    # Build comprehensive search candidates
    raw_name = Path(unquoted).name or Path(raw).name
    clean_name = re.sub(r"^[0-9a-fA-F]{8}_", "", raw_name)
    safe_name = re.sub(r"[^\w\-_.]", "_", clean_name)

    candidates = list(dict.fromkeys([
        raw,
        unquoted,
        raw_name,
        clean_name,
        safe_name,
        clean_name.replace("_", " "),
        clean_name.replace(" ", "_"),
        safe_name.lower(),
        clean_name.lower(),
        Path(unquoted).stem,
        Path(clean_name).stem,
    ]))

    # 2. Check in shared templates directory (My Templates / Uploaded)
    if templates_dir and templates_dir.is_dir():
        for cand in candidates:
            try:
                p = (templates_dir / cand).resolve()
                if p.is_file():
                    return p
            except Exception:
                pass
        try:
            for f in templates_dir.iterdir():
                if not f.is_file():
                    continue
                f_clean = re.sub(r"^[0-9a-fA-F]{8}_", "", f.name)
                f_safe = re.sub(r"[^\w\-_.]", "_", f_clean)
                if (
                    f.name.lower() in [c.lower() for c in candidates]
                    or f_clean.lower() in [c.lower() for c in candidates]
                    or f_safe.lower() in [c.lower() for c in candidates]
                    or f.name.endswith(safe_name)
                    or f.name.endswith(clean_name)
                    or f.stem.lower() in [c.lower() for c in candidates]
                ):
                    return f.resolve()
        except Exception:
            pass

    # 3. Check in overlays directory (matching any camera's uploaded copy)
    if overlays_dir and overlays_dir.is_dir():
        for cand in candidates:
            try:
                p = (overlays_dir / cand).resolve()
                if p.is_file():
                    return p
            except Exception:
                pass
        try:
            for f in overlays_dir.iterdir():
                if not f.is_file():
                    continue
                f_clean = re.sub(r"^[0-9a-fA-F]{8}_", "", f.name)
                f_safe = re.sub(r"[^\w\-_.]", "_", f_clean)
                if (
                    f.name.lower() in [c.lower() for c in candidates]
                    or f_clean.lower() in [c.lower() for c in candidates]
                    or f_safe.lower() in [c.lower() for c in candidates]
                    or f.name.endswith(safe_name)
                    or f.name.endswith(clean_name)
                    or f.stem.lower() in [c.lower() for c in candidates]
                ):
                    return f.resolve()
        except Exception:
            pass

    # 4. Check in standard vMix preset roots and user documents (recursively!)
    search_roots = list(VMIX_PRESET_DIRS)
    user_docs = Path(os.path.expanduser(r"~\Documents\vMix\Titles")).resolve()
    if user_docs.is_dir():
        search_roots.append(user_docs)

    for root in search_roots:
        if not root.is_dir():
            continue
        for cand in candidates:
            try:
                cand_p = (root / cand).resolve()
                if cand_p.is_file():
                    return cand_p
            except Exception:
                pass
        # Recursive match in subfolders (e.g. GT ScoreBoard, GT Title, etc.)
        for cand in (clean_name, safe_name, clean_name.replace("_", " "), clean_name.replace(" ", "_")):
            if not cand or len(cand) < 3:
                continue
            try:
                match = next(root.rglob(cand), None)
                if match and match.is_file():
                    return match.resolve()
            except Exception:
                pass

    return None


def save_uploaded_overlay(
    cam_id: str,
    filename: str,
    content: bytes,
    overlays_dir: Path,
    templates_dir: Path | None = None,
) -> dict:
    """Save an uploaded file both to shared templates folder and camera overlay."""
    overlays_dir.mkdir(parents=True, exist_ok=True)
    clean_name = re.sub(r"^[0-9a-fA-F]{8}_", "", filename)
    safe_name = re.sub(r"[^\w\-_.]", "_", clean_name)

    # 1. Save to shared templates directory so ANY other camera can reuse it
    if templates_dir:
        try:
            templates_dir.mkdir(parents=True, exist_ok=True)
            shared_path = templates_dir / safe_name
            with open(shared_path, "wb") as f:
                f.write(content)
        except Exception as e:
            log.warning("Could not save to shared templates dir: %s", e)

    # 2. Save to camera-specific overlay
    target_path = overlays_dir / f"{cam_id}_{safe_name}"
    with open(target_path, "wb") as f:
        f.write(content)

    return build_overlay_config(cam_id, clean_name, target_path)


def load_preset_overlay(cam_id: str, preset_path: Path, overlays_dir: Path) -> dict:
    """Copy a preset or template into the overlays directory for this camera and configure it."""
    overlays_dir.mkdir(parents=True, exist_ok=True)
    clean_name = re.sub(r"^[0-9a-fA-F]{8}_", "", preset_path.name)
    safe_name = re.sub(r"[^\w\-_.]", "_", clean_name)
    target_path = overlays_dir / f"{cam_id}_{safe_name}"

    if preset_path.resolve() != target_path.resolve():
        shutil.copy2(preset_path, target_path)
    return build_overlay_config(cam_id, clean_name, target_path)


def build_overlay_config(cam_id: str, original_filename: str, file_path: Path) -> dict:
    """Construct an overlay settings dictionary for a saved overlay file."""
    ext = file_path.suffix.lower()
    is_gt = (ext == ".gtzip") or is_gtzip(file_path)

    if is_gt:
        text_elements = extract_gtzip_text_elements(file_path)
        text_values = {elem["name"]: elem["default"] for elem in text_elements}
        return {
            "enabled": True,
            "filename": original_filename,
            "file_path": str(file_path.name),  # store relative filename within overlays dir
            "type": "gtzip",
            "opacity": 1.0,
            "text_values": text_values,
            "text_elements": text_elements,
            "element_styles": {},
            "custom_texts": [],
        }
    else:
        return {
            "enabled": True,
            "filename": original_filename,
            "file_path": str(file_path.name),
            "type": "image",
            "opacity": 1.0,
            "text_values": {},
            "text_elements": [],
            "element_styles": {},
            "custom_texts": [],
        }


def render_overlay(
    overlay: dict,
    overlays_dir: Path,
    templates_dir: Path | None = None,
) -> tuple[bytes, str] | None:
    """Render the overlay file into response bytes and MIME content-type."""
    if not overlay:
        return None

    ovl_type = overlay.get("type", "")
    text_values = overlay.get("text_values", {})
    element_styles = overlay.get("element_styles", {})
    custom_texts = overlay.get("custom_texts", [])

    raw_path = overlay.get("file_path", "")
    if ovl_type == "custom" or not raw_path:
        custom_svg_items = "\n".join([render_custom_text_svg(ct, 1920, 1080) for ct in custom_texts if ct])
        svg_str = (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="100%" height="100%">\n'
            f'<defs>\n'
            f'  <filter id="cv_shadow" x="-30%" y="-30%" width="160%" height="160%">\n'
            f'    <feDropShadow dx="2" dy="2" stdDeviation="3" flood-color="#000000" flood-opacity="0.85"/>\n'
            f'  </filter>\n'
            f'</defs>\n'
            f'{custom_svg_items}\n'
            f'</svg>'
        )
        return (svg_str.encode("utf-8"), "image/svg+xml")

    file_path = overlays_dir / raw_path if not os.path.isabs(raw_path) else Path(raw_path)
    if not file_path.is_file():
        found = find_preset_by_path(raw_path, templates_dir, overlays_dir)
        if found and found.is_file():
            file_path = found
        else:
            return None

    if ovl_type == "gtzip" or file_path.suffix.lower() == ".gtzip":
        try:
            svg_str = gtzip_to_svg(file_path, text_values, element_styles, custom_texts)
            return (svg_str.encode("utf-8"), "image/svg+xml")
        except Exception as e:
            log.warning("Failed to render gtzip %s: %s", file_path, e)
            title = Path(overlay.get("filename", file_path.stem)).stem
            sample = generate_sample_template_svg(title, "Title Template")
            return (sample.encode("utf-8"), "image/svg+xml")
    else:
        # Regular image (PNG, JPG, SVG, WebP, GIF)
        if custom_texts:
            mime, _ = mimetypes.guess_type(str(file_path))
            if not mime:
                mime = "image/png"
            raw_bytes = file_path.read_bytes()
            b64 = base64.b64encode(raw_bytes).decode("ascii")
            data_uri = f"data:{mime};base64,{b64}"
            custom_svg_items = "\n".join([render_custom_text_svg(ct, 1920, 1080) for ct in custom_texts if ct])
            svg_str = (
                f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="100%" height="100%">\n'
                f'<defs>\n'
                f'  <filter id="cv_shadow" x="-30%" y="-30%" width="160%" height="160%">\n'
                f'    <feDropShadow dx="2" dy="2" stdDeviation="3" flood-color="#000000" flood-opacity="0.85"/>\n'
                f'  </filter>\n'
                f'</defs>\n'
                f'<image href="{data_uri}" x="0" y="0" width="1920" height="1080" preserveAspectRatio="none"/>\n'
                f'{custom_svg_items}\n'
                f'</svg>'
            )
            return (svg_str.encode("utf-8"), "image/svg+xml")
        else:
            mime, _ = mimetypes.guess_type(str(file_path))
            if not mime:
                mime = "image/png"
            try:
                return (file_path.read_bytes(), mime)
            except Exception:
                return None
