#!/bin/bash

EXT_UUID="clipboard-manager@Nitor112221.github.io"

echo "🔨 Пересборка и установка..."
npm run build:install

echo "🔄 Выгрузка старой версии..."
# Используем D-Bus для принудительной выгрузки
busctl --user call org.gnome.Shell /org/gnome/Shell/Extensions org.gnome.Shell.Extensions UnloadExtension s "$EXT_UUID" 2>/dev/null || true

echo "⏳ Ожидание..."
sleep 1

echo "🔄 Загрузка новой версии..."
busctl --user call org.gnome.Shell /org/gnome/Shell/Extensions org.gnome.Shell.Extensions LoadExtension s "$EXT_UUID" 2>/dev/null || true

echo "✅ Готово. Расширение перезагружено."
echo "📜 Логи (Ctrl+C для выхода):"
journalctl -f -o cat /usr/bin/gnome-shell | grep -i "clipboard-manager"
