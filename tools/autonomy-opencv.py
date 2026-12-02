#!/usr/bin/env python3
"""Read QR evidence from a downloaded StockTrace frame or a local camera image."""
import argparse
import json
from pathlib import Path

import cv2


def decode(image, virtual_frame=False):
    detector = cv2.QRCodeDetector()
    if virtual_frame:
        height, width = image.shape[:2]
        if height != 132 or width % height or not 1 <= width // height <= 3:
            raise ValueError("Expected a StockTrace virtual frame (132 px square tiles)")
        results = []
        for x in range(0, width, height):
            value, points, _ = detector.detectAndDecode(image[:, x:x + height])
            if value:
                corners = points.reshape(-1, 2)
                corners[:, 0] += x
                results.append({"value": value, "outline": corners.tolist()})
        return results
    found, values, points, _ = detector.detectAndDecodeMulti(image)
    if found:
        return [{"value": value, "outline": corners.tolist()} for value, corners in zip(values, points) if value]
    value, points, _ = detector.detectAndDecode(image)
    return [{"value": value, "outline": points.reshape(-1, 2).tolist()}] if value else []


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image", type=Path)
    parser.add_argument("--virtual-frame", action="store_true")
    args = parser.parse_args()
    image = cv2.imread(str(args.image))
    if image is None:
        parser.error("Image could not be opened")
    try:
        detections = decode(image, args.virtual_frame)
    except ValueError as error:
        parser.error(str(error))
    print(json.dumps({"backend": "OpenCV", "detections": detections}, indent=2))


if __name__ == "__main__":
    main()
