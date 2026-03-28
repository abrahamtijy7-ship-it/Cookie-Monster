Add-Type -AssemblyName System.Drawing

function New-Icon {
    param([int]$Size, [string]$Path)
    
    $bmp = New-Object System.Drawing.Bitmap($Size, $Size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    
    # Shield blue background
    $shieldBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(42, 92, 130))
    $g.Clear([System.Drawing.Color]::Transparent)
    
    $s = $Size / 128.0
    
    # Shield path points
    $shieldPoints = @(
        (New-Object System.Drawing.PointF((64*$s), (14*$s))),
        (New-Object System.Drawing.PointF((106*$s), (32*$s))),
        (New-Object System.Drawing.PointF((106*$s), (60*$s))),
        (New-Object System.Drawing.PointF((90*$s), (85*$s))),
        (New-Object System.Drawing.PointF((64*$s), (112*$s))),
        (New-Object System.Drawing.PointF((38*$s), (85*$s))),
        (New-Object System.Drawing.PointF((22*$s), (60*$s))),
        (New-Object System.Drawing.PointF((22*$s), (32*$s)))
    )
    $g.FillPolygon($shieldBrush, $shieldPoints)
    
    # Cookie circle
    $cookieBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(245, 166, 35))
    $cx = 64*$s - 24*$s
    $cy = 68*$s - 24*$s
    $cd = 48*$s
    $g.FillEllipse($cookieBrush, $cx, $cy, $cd, $cd)
    
    # Chocolate chips
    $chipBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(139, 94, 60))
    $chips = @(
        @(56, 60, 3.5),
        @(72, 62, 3),
        @(60, 74, 3.2),
        @(70, 78, 2.5),
        @(52, 70, 2.8)
    )
    foreach ($chip in $chips) {
        $x = $chip[0]*$s - $chip[2]*$s
        $y = $chip[1]*$s - $chip[2]*$s
        $d = $chip[2]*$s*2
        $g.FillEllipse($chipBrush, $x, $y, $d, $d)
    }
    
    # Checkmark
    $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(80, 227, 194), [Math]::Max(1, 4*$s))
    $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $g.DrawLine($pen, (52*$s), (40*$s), (60*$s), (48*$s))
    $g.DrawLine($pen, (60*$s), (48*$s), (78*$s), (30*$s))
    
    $g.Dispose()
    $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    Write-Output "Created: $Path ($Size x $Size)"
}

$basePath = "c:\Users\abrah\OneDrive\Desktop\Cookie Tracker\icons"
New-Icon -Size 16 -Path "$basePath\icon16.png"
New-Icon -Size 48 -Path "$basePath\icon48.png"
New-Icon -Size 128 -Path "$basePath\icon128.png"
Write-Output "All icons generated!"
