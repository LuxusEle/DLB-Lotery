"""Rotate the overview and rectify the ten tickets in the supplied 960×1280 photo."""
import argparse
from pathlib import Path

import cv2
import numpy as np

# Original-image paper corners, clockwise from top left.
# Rows follow the upright overview, left to right.
CORNERS = [
    [(482,105),(932,100),(932,321),(481,318)],
    [(480,325),(939,330),(928,551),(478,537)],
    [(480,539),(935,562),(923,773),(472,739)],
    [(472,742),(920,777),(897,978),(463,938)],
    [(460,940),(896,980),(879,1177),(453,1141)],
    [(65,117),(476,105),(475,318),(64,320)],
    [(64,325),(476,325),(473,535),(62,528)],
    [(60,531),(472,539),(465,739),(58,721)],
    [(57,727),(464,743),(455,938),(54,920)],
    [(55,923),(453,940),(449,1140),(59,1106)],
]


def rectify(image, corners):
    points = np.float32(corners)[[1, 2, 3, 0]]
    width = round(max(np.linalg.norm(points[1] - points[0]),
                      np.linalg.norm(points[2] - points[3])))
    height = round(max(np.linalg.norm(points[3] - points[0]),
                       np.linalg.norm(points[2] - points[1])))
    rectangle = np.float32([(0, 0), (width - 1, 0),
                            (width - 1, height - 1), (0, height - 1)])
    transform = cv2.getPerspectiveTransform(points, rectangle)
    return cv2.warpPerspective(image, transform, (width, height))


def save(path, image):
    if not cv2.imwrite(str(path), image):
        raise OSError(f"Could not write {path}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    image = cv2.imread(str(args.image), cv2.IMREAD_UNCHANGED)
    if image is None or image.shape[:2] != (1280, 960):
        parser.error("Expected a readable 960 by 1280 image matching the supplied photo.")

    args.output.mkdir(parents=True, exist_ok=True)
    upright = cv2.rotate(image, cv2.ROTATE_90_COUNTERCLOCKWISE)
    save(args.output / "upright.png", upright)

    tickets = [rectify(image, corners) for corners in CORNERS]
    cell_width = max(ticket.shape[1] for ticket in tickets) + 16
    cell_height = max(ticket.shape[0] for ticket in tickets) + 16
    sheet = np.full((cell_height * 2, cell_width * 5, 3), 245, np.uint8)
    for index, ticket in enumerate(tickets):
        save(args.output / f"ticket-{index + 1:02}.png", ticket)
        row, col = divmod(index, 5)
        y, x = row * cell_height + 8, col * cell_width + 8
        height, width = ticket.shape[:2]
        if ticket.ndim == 2:
            ticket = cv2.cvtColor(ticket, cv2.COLOR_GRAY2BGR)
        sheet[y:y + height, x:x + width] = ticket[:, :, :3]
    save(args.output / "rectified-sheet.png", sheet)


if __name__ == "__main__":
    main()
