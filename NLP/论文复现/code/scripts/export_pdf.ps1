# 用 PowerPoint COM 把 slides.pptx 导出为 slides.pdf（本机无 LibreOffice；16:9 960x540pt）
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File scripts/export_pdf.ps1 [-Pptx 路径] [-Pdf 路径]
# 日期: 2026-11-28
#
# 2026-11-28
# 变更说明：
#   1. 初版：打开 pptx（只读、无窗口）→ SaveAs 格式 32（ppSaveAsPDF）→ 关闭并退出 PowerPoint。
# 2026-11-29
# 变更说明：
#   1. 文件改为 UTF-8 with BOM 保存：Windows PowerShell 5.1 把无 BOM 的 UTF-8 中文注释按 ANSI 解析，
#      报 ParserError（UnexpectedToken），首版从未成功运行过。
param(
  [string]$Pptx = (Join-Path $PSScriptRoot "..\..\slides.pptx"),
  [string]$Pdf  = (Join-Path $PSScriptRoot "..\..\slides.pdf")
)
$Pptx = (Resolve-Path $Pptx).Path
$Pdf  = [System.IO.Path]::GetFullPath($Pdf)
$app = $null; $pres = $null
try {
  # New-Object -ComObject PowerPoint.Application：启动本机 PowerPoint（COM 自动化）
  $app = New-Object -ComObject PowerPoint.Application
  # Presentations.Open(文件, ReadOnly=true, Untitled=false, WithWindow=false)
  $pres = $app.Presentations.Open($Pptx, $true, $false, $false)
  # SaveAs(路径, 32)：32 = ppSaveAsPDF
  $pres.SaveAs($Pdf, 32)
  Write-Output "PDF -> $Pdf ($($pres.Slides.Count) slides)"
} finally {
  if ($pres) { $pres.Close() }
  if ($app)  { $app.Quit() }
}
