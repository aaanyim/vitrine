"""Lit le contenu d'un QR dans une image (PNG) ou dans la premiere page d'un PDF (affiche, autocollant).

Usage : python3 -I scripts/lire-qr.py <fichier> ; imprime le contenu, ou rien si aucun QR n'est lu.
Lecture seule (OpenCV + pdfium) ; aucune adresse, aucun envoi.
"""
import sys

import cv2
import numpy as np


def pages(path):
    if path.lower().endswith(".pdf"):
        import pypdfium2 as pdfium
        pdf = pdfium.PdfDocument(path)
        for scale in (2, 3, 4, 6):
            # Sans Pillow : l'image rendue est deja en BGR (ou BGRA), l'ordre d'OpenCV
            arr = np.ascontiguousarray(pdf[0].render(scale=scale).to_numpy())
            yield cv2.cvtColor(arr, cv2.COLOR_BGRA2BGR) if arr.ndim == 3 and arr.shape[2] == 4 else arr
    else:
        img = cv2.imread(path)
        if img is not None:
            yield img
            yield cv2.resize(img, None, fx=0.5, fy=0.5)


def images(path):
    """Chaque rendu, puis en gris et en noir et blanc (les anciennes versions d'OpenCV lisent mal une affiche)."""
    for img in pages(path):
        yield img
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        yield gray
        yield cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]


def detectors():
    yield cv2.QRCodeDetector()
    if hasattr(cv2, "QRCodeDetectorAruco"):
        yield cv2.QRCodeDetectorAruco()


def read(path):
    dets = list(detectors())
    for img in images(path):
        for det in dets:
            try:
                text, _, _ = det.detectAndDecode(img)
                if text:
                    return text
                ok, texts, _, _ = det.detectAndDecodeMulti(img)
                found = [t for t in (texts or []) if t] if ok else []
                if found:
                    return found[0]
            except cv2.error:
                continue
    return ""


if __name__ == "__main__":
    print(read(sys.argv[1]))
