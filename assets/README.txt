This folder contains icons for the PageSage AI extension.

Already included:
- icon.svg  (vector source for the logo)

To generate the PNGs required by Chrome (as referenced in manifest.json):
- icon16.png
- icon48.png
- icon128.png

You can export them from icon.svg using any image tool (Figma, Sketch, Affinity, etc.)
or command-line tools. For example, using ImageMagick (if installed):

  # 16x16
  convert -background none -resize 16x16 icon.svg icon16.png

  # 48x48
  convert -background none -resize 48x48 icon.svg icon48.png

  # 128x128
  convert -background none -resize 128x128 icon.svg icon128.png



