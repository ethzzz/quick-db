param(
  [string]$SourceImg = "build\icon-source.jpg",
  [string]$OutIco = "build\icon.ico",
  [string]$OutPng = "build\icon.png"
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$srcPath = Join-Path $root $SourceImg
$icoPath = Join-Path $root $OutIco
$pngPath = Join-Path $root $OutPng

if (-not (Test-Path $srcPath)) {
  throw "Source image not found: $srcPath"
}

function New-RoundedRectPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

$rawBmp = New-Object System.Drawing.Bitmap($srcPath)
try {
  $w = $rawBmp.Width
  $h = $rawBmp.Height

  # Detect tight bounding box of the blue icon tile (ignoring outer white background & drop shadow)
  $minX = $w; $minY = $h; $maxX = 0; $maxY = 0
  for ($y = 0; $y -lt $h; $y += 2) {
    for ($x = 0; $x -lt $w; $x += 2) {
      $c = $rawBmp.GetPixel($x, $y)
      # Blue tile pixels have noticeably higher B than R or strong saturation
      if (($c.B - $c.R) -gt 28 -or $c.R -lt 215) {
        if ($x -lt $minX) { $minX = $x }
        if ($x -gt $maxX) { $maxX = $x }
        if ($y -lt $minY) { $minY = $y }
        if ($y -gt $maxY) { $maxY = $y }
      }
    }
  }

  # Inset slightly (2px) to eliminate any faint white anti-alias halo along outer edge
  $inset = 3
  $cropX = [Math]::Max(0, $minX + $inset)
  $cropY = [Math]::Max(0, $minY + $inset)
  $cropW = [Math]::Min($w - $cropX, ($maxX - $minX) - $inset * 2)
  $cropH = [Math]::Min($h - $cropY, ($maxY - $minY) - $inset * 2)
  $side = [Math]::Min($cropW, $cropH)
  $cropRect = New-Object System.Drawing.Rectangle($cropX, $cropY, $side, $side)

  $sizes = @(16, 32, 48, 64, 128, 256)
  $pngBuffers = @()

  foreach ($size in $sizes) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $gfx = [System.Drawing.Graphics]::FromImage($bmp)
    try {
      $gfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $gfx.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
      $gfx.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $gfx.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
      $gfx.Clear([System.Drawing.Color]::Transparent)

      # 4% outer transparent margin + 22% squircle-like corner radius
      $pad = [float]($size * 0.04)
      $drawSide = [float]($size - $pad * 2)
      $radius = [float]($drawSide * 0.22)
      $clipPath = New-RoundedRectPath $pad $pad $drawSide $drawSide $radius
      try {
        $gfx.SetClip($clipPath)
        $destRect = New-Object System.Drawing.RectangleF($pad, $pad, $drawSide, $drawSide)
        $gfx.DrawImage($rawBmp, $destRect, [System.Drawing.RectangleF]$cropRect, [System.Drawing.GraphicsUnit]::Pixel)
      } finally {
        $clipPath.Dispose()
      }
    } finally {
      $gfx.Dispose()
    }

    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bytes = $ms.ToArray()
    $ms.Dispose()

    if ($size -eq 256) {
      [System.IO.File]::WriteAllBytes($pngPath, $bytes)
    }

    $pngBuffers += ,@{ Size = $size; Bytes = $bytes }
    $bmp.Dispose()
  }
} finally {
  $rawBmp.Dispose()
}

$outStream = [System.IO.File]::Open($icoPath, [System.IO.FileMode]::Create)
$writer = New-Object System.IO.BinaryWriter($outStream)
try {
  $writer.Write([UInt16]0)
  $writer.Write([UInt16]1)
  $writer.Write([UInt16]$pngBuffers.Count)

  $offset = 6 + (16 * $pngBuffers.Count)
  foreach ($entry in $pngBuffers) {
    $dim = if ($entry.Size -ge 256) { [Byte]0 } else { [Byte]$entry.Size }
    $writer.Write($dim)
    $writer.Write($dim)
    $writer.Write([Byte]0)
    $writer.Write([Byte]0)
    $writer.Write([UInt16]1)
    $writer.Write([UInt16]32)
    $writer.Write([UInt32]$entry.Bytes.Length)
    $writer.Write([UInt32]$offset)
    $offset += $entry.Bytes.Length
  }

  foreach ($entry in $pngBuffers) {
    $writer.Write($entry.Bytes)
  }
} finally {
  $writer.Dispose()
  $outStream.Dispose()
}

Write-Host "[icon] generated $OutPng (256x256 transparent) and $OutIco ($($sizes -join ', ') px)"
