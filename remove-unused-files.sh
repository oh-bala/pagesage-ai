#!/bin/bash
# Script to remove unused files from the repository
# Run with: bash remove-unused-files.sh

set -e

echo "🔍 Checking for unused files..."
echo ""

# Files to remove
FILES_TO_REMOVE=(
    "background.js"
    "overlay.html"
)

# Optional file (commented out - uncomment if you want to remove it)
# FILES_TO_REMOVE+=("src/content/content-script.js")

echo "📋 Files to be removed:"
for file in "${FILES_TO_REMOVE[@]}"; do
    if [ -f "$file" ]; then
        lines=$(wc -l < "$file" | tr -d ' ')
        echo "  - $file ($lines lines)"
    else
        echo "  - $file (not found, skipping)"
    fi
done

echo ""
read -p "⚠️  Are you sure you want to remove these files? (y/N): " -n 1 -r
echo ""

if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "❌ Cancelled. No files were removed."
    exit 1
fi

echo ""
echo "🗑️  Removing files..."

for file in "${FILES_TO_REMOVE[@]}"; do
    if [ -f "$file" ]; then
        rm "$file"
        echo "  ✅ Removed: $file"
    else
        echo "  ⚠️  Not found: $file (skipping)"
    fi
done

echo ""
echo "✅ Done! Files removed successfully."
echo ""
echo "📝 Next steps:"
echo "  1. Test the extension to ensure it still works"
echo "  2. Update SUBMISSION_GUIDE.md if needed"
echo "  3. Commit the changes: git add -A && git commit -m 'Remove unused files'"
