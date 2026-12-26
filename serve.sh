#!/bin/sh
# Opens Tara on this Mac only: http://localhost:8731
cd "$(dirname "$0")/app" && exec python3 -I -m http.server 8731 --bind 127.0.0.1
