import os
import sys
import PyInstaller.__main__

repo_root = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, repo_root)
os.chdir(repo_root)

frontend_assets = os.path.join(repo_root, 'frontend', 'dist', 'thermometer-control', 'browser')
if not os.path.isdir(frontend_assets):
    raise FileNotFoundError("Build the Angular frontend first: cd frontend && npm install && npm run build")

# Run PyInstaller build
args = [
    'main.py',
    '--name=main',
    '--debug', 'all',
    '--onedir',
    '--windowed',
    '--icon=icon.ico',
    '--exclude=PyQt5',
    '--paths=.',
    '--add-data', f'input_files{os.pathsep}input_files',
    '--add-data', f'{frontend_assets}{os.pathsep}frontend/dist/thermometer-control/browser',
    '--clean'
]

print("\nRunning PyInstaller with the following args:")
for a in args:
    print(" ", a)

PyInstaller.__main__.run(args)
