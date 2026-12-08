"""Colour strip preparation for counting (vision-model-pill-count, decision 6). Not the label-reading cleanup:
the colour of a pill is the strongest clue, so nothing here turns the picture grey."""
import cv2
import numpy as np

from .config import env

MAX_SIDE = 1024
STRIP_SHARE = (0.2, 0.95)  # the outline must fill 20% to 95% of the frame; a full-frame outline is no outline


def min_sharpness() -> float:
    """STRIP_MIN_SHARPNESS: a frame below it is not sent. Low (12) because a plain strip scores low yet reads well."""
    try:
        return max(0.0, float(env("STRIP_MIN_SHARPNESS", "12")))
    except ValueError:
        return 12.0


def crop_enabled() -> bool:
    """STRIP_CROP: off unless asked for. The outline is the biggest edge shape, which a busy background can beat (design decision 13)."""
    return env("STRIP_CROP", "").strip().lower() in ("on", "1", "true", "yes")


def sharpness(img) -> float:
    """Variance of the Laplacian on the centre half, on a copy 720 px wide (the scale the floor was measured at)."""
    h, w = img.shape[:2]
    small = cv2.resize(img, (720, max(1, round(h * 720 / w)))) if w != 720 else img
    sh, sw = small.shape[:2]
    centre = small[sh // 4: sh * 3 // 4, sw // 4: sw * 3 // 4]
    return float(cv2.Laplacian(cv2.cvtColor(centre, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var())


def crop_strip(img):
    """The strip straightened and cut out, or None when no outline of a plausible size is found.
    shortcut: the biggest edge outline is taken as the strip; a busy background can fool it, so the whole frame is the fallback."""
    h, w = img.shape[:2]
    gray = cv2.GaussianBlur(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), (5, 5), 0)
    edges = cv2.dilate(cv2.Canny(gray, 40, 120), np.ones((5, 5), np.uint8), iterations=2)
    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None
    (cx, cy), (rw, rh), angle = cv2.minAreaRect(max(contours, key=cv2.contourArea))
    if not STRIP_SHARE[0] <= rw * rh / (w * h) <= STRIP_SHARE[1]:
        return None
    angle = angle % 90  # a turn of the outline: the nearest upright position is within 45 degrees
    if angle > 45:
        angle -= 90
        rw, rh = rh, rw
    upright = cv2.warpAffine(img, cv2.getRotationMatrix2D((cx, cy), angle, 1.0), (w, h), borderMode=cv2.BORDER_REPLICATE)
    x0, y0 = max(0, round(cx - rw / 2)), max(0, round(cy - rh / 2))
    cut = upright[y0: round(cy + rh / 2), x0: round(cx + rw / 2)]
    return cut if cut.size else None


def prepare(jpeg: bytes) -> dict:
    """{jpeg, sharpness, cropped, blurry}: the picture to send, or jpeg None when the frame is too blurry (no model is asked)."""
    img = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("not a picture")
    score = round(sharpness(img), 1)
    if score < min_sharpness():
        return {"jpeg": None, "sharpness": score, "cropped": False, "blurry": True}
    cut = crop_strip(img) if crop_enabled() else None
    out = img if cut is None else cut
    lab = cv2.cvtColor(out, cv2.COLOR_BGR2LAB)  # brightness only: the colours stay true
    lab[:, :, 0] = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(lab[:, :, 0])
    out = cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)
    out = cv2.addWeighted(out, 1.3, cv2.GaussianBlur(out, (0, 0), 2), -0.3, 0)  # light sharpening
    scale = min(1.0, MAX_SIDE / max(out.shape[:2]))  # never enlarged
    if scale < 1:
        out = cv2.resize(out, (round(out.shape[1] * scale), round(out.shape[0] * scale)), interpolation=cv2.INTER_AREA)
    ok, encoded = cv2.imencode(".jpg", out, [cv2.IMWRITE_JPEG_QUALITY, 90])
    return {"jpeg": encoded.tobytes(), "sharpness": score, "cropped": cut is not None, "blurry": False}
