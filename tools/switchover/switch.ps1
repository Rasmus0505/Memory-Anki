# 新核心一键切换：试用确认后由你本人运行。说明见 core_switch.py 顶部。
$ErrorActionPreference = "Stop"
$env:PYTHONIOENCODING = "utf-8"
python "$PSScriptRoot\core_switch.py" switch @args
exit $LASTEXITCODE
