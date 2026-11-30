# 回退到旧版（切换后学的内容保留）。说明见 core_switch.py 顶部。
$ErrorActionPreference = "Stop"
$env:PYTHONIOENCODING = "utf-8"
python "$PSScriptRoot\core_switch.py" rollback @args
exit $LASTEXITCODE
