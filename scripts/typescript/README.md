# FDEスクリプトのTypeScript版

このフォルダーは、FDEワークフローで使うPythonコマンドのTypeScript対応実装です。標準の実行版はPythonのままです。TypeScript版は、処理の流れを読みやすくするために同じロジックを移した参照用コードです。

| Pythonの実行版 | TypeScriptの参照版 |
| --- | --- |
| scripts/fde_common.py | scripts/typescript/fde_common.ts |
| scripts/fde_status.py | scripts/typescript/fde_status.ts |
| scripts/fde_check.py | scripts/typescript/fde_check.ts |
| scripts/fde_init.py | scripts/typescript/fde_init.ts |

TypeScript版はNode.js標準モジュールだけを使います。実行する場合はTypeScript runnerのtsxが必要です。例: `npx tsx scripts/typescript/fde_status.ts ./discovery/example`

Python版とTypeScript版を同時に更新し、標準の実行先はPython版として扱ってください。
