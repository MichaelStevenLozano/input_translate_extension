Add-Type -AssemblyName System.Drawing

function New-Icon {
    param([int]$Size, [string]$Path)

    $bmp = New-Object System.Drawing.Bitmap($Size, $Size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

    $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(26, 115, 232))
    $g.FillEllipse($bgBrush, 0, 0, $Size - 1, $Size - 1)

    $fgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
    $pen = New-Object System.Drawing.Pen($fgBrush, [Math]::Max(1, $Size * 0.04))

    $centerX = $Size / 2
    $centerY = $Size / 2

    $r = $Size * 0.24
    $g.DrawEllipse($pen, $centerX - $r, $centerY - 0.4 * $r, $r * 2, $r * 2)

    $g.DrawLine($pen, $centerX, $centerY - 1.4 * $r, $centerX, $centerY + 1.4 * $r)
    $g.DrawLine($pen, $centerX + $r, $centerY + 0.4 * $r, $centerX - $r, $centerY + 0.4 * $r)

    $arrowY = $centerY + $r * 1.35
    $aw = $r * 0.35
    $g.DrawLine($pen, $centerX - $aw, $arrowY - $aw, $centerX, $arrowY)
    $g.DrawLine($pen, $centerX + $aw, $arrowY - $aw, $centerX, $arrowY)

    $g.Dispose()
    $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
}

$iconDir = "C:\Users\glori\Documents\input translate\icons"
New-Icon -Size 16 -Path "$iconDir\icon16.png"
New-Icon -Size 48 -Path "$iconDir\icon48.png"
New-Icon -Size 128 -Path "$iconDir\icon128.png"

Write-Output "Icons generated successfully."
