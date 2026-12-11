#!/bin/bash
# Nama lama, tetap bisa dipakai. Isinya sama dengan setup-linux.sh (Linux dan Raspberry Pi).
exec bash "$(dirname "${BASH_SOURCE[0]}")/setup-linux.sh" "$@"
