"""Lit le contenu d'un QR dans une image (PNG) ou dans la premiere page d'un PDF (affiche, autocollant).

Usage : python3 -I scripts/lire-qr.py <fichier> ; imprime le contenu, ou rien si aucun QR n'est lu.
Lecture seule (OpenCV + pdfium) ; aucune adresse, aucun envoi.
"""
import sys

import cv2
import numpy as np


def images(path):
    if path.lower().endswith(".pdf"):
        import pypdfium2 as pdfium
        pdf = pdfium.PdfDocument(path)
        for scale in (2, 4):
            pil = pdf[0].render(scale=scale).to_pil().convert("RGB")
            yield cv2.cvtColor(np.array(pil), cv2.COLOR_RGB2BGR)
    else:
        img = cv2.imread(path)
        if img is not None:
            yield img
            yield cv2.resize(img, None, fx=0.5, fy=0.5)


def read(path):
    det = cv2.QRCodeDetector()
    for img in images(path):
        text, _, _ = det.detectAndDecode(img)
        if text:
            return text
        ok, texts, _, _ = det.detectAndDecodeMulti(img)
        if ok:
            found = [t for t in texts if t]
            if found:
                return found[0]
    return ""


if __name__ == "__main__":
    print(read(sys.argv[1]))
