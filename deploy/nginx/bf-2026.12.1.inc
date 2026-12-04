# Include inside the HTTPS server block for bf.hs-fpv.com.
location ^~ /api/2026.12.1/ {
    proxy_pass http://127.0.0.1:4182/api/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}

location = /v/2026.12.1 { return 308 /v/2026.12.1/; }

location ^~ /v/2026.12.1/assets/ {
    alias /www/wwwroot/bf.hs-fpv.com/apps/2026.12.1/current/assets/;
    expires 1y;
    try_files $uri =404;
}

location ^~ /v/2026.12.1/ {
    alias /www/wwwroot/bf.hs-fpv.com/apps/2026.12.1/current/;
    expires -1;
    try_files $uri $uri/ /v/2026.12.1/index.html;
}
