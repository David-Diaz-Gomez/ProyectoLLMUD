@echo off
chcp 65001 >nul
echo ====================================
echo INSTALANDO DEPENDENCIAS PYTHON
echo ====================================
pip install -r requirements.txt

echo ====================================
echo INICIANDO PANEL DE CONTROL NEO
echo ====================================
py Python/Ejecutable.py
pause