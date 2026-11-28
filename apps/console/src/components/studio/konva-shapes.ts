/*
 * Konva's core with only the shapes Coach Studio draws (board-canvas.tsx and
 * pitch/realistic-surface.tsx). The full `konva` build also carries the filters and the shapes the
 * board never uses (Image, Ring, Sprite, Star, TextPath, Wedge): about 7.5 KiB gzip the board editor
 * downloaded for nothing (studio budget audit, 28 Nov 2026). Importing this module registers the
 * shapes on Konva's core; a new shape on the board is added here first.
 */
import "konva/lib/shapes/Arc";
import "konva/lib/shapes/Arrow";
import "konva/lib/shapes/Circle";
import "konva/lib/shapes/Ellipse";
import "konva/lib/shapes/Label";
import "konva/lib/shapes/Line";
import "konva/lib/shapes/Path";
import "konva/lib/shapes/Rect";
import "konva/lib/shapes/RegularPolygon";
import "konva/lib/shapes/Text";
import "konva/lib/shapes/Transformer";
