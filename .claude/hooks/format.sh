#!/bin/bash
file=$(jq -r '.tool_input.file_path // empty')
cd "$CLAUDE_PROJECT_DIR" || exit 0
case "$file" in
  "$PWD"/supabase/*.ts) ;;
  *) exit 0 ;;
esac
command -v deno >/dev/null && deno fmt --quiet "$file"
exit 0
