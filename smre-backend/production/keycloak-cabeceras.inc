# Se reenvían las cabeceras originales sin cambiarlas: Keycloak arma el issuer
# con el Host y X-Forwarded-Proto que pone Cloudflare (https) y, en la red
# interna, con los de la API (http). Si nginx las reemplazara, cambiaría el
# issuer y los tokens dejarían de validar.
proxy_http_version 1.1;
proxy_set_header Host $http_host;
proxy_set_header X-Forwarded-Proto $http_x_forwarded_proto;
proxy_set_header X-Forwarded-Host $http_x_forwarded_host;
proxy_set_header X-Forwarded-Port $http_x_forwarded_port;
proxy_set_header X-Forwarded-For $http_x_forwarded_for;
proxy_buffer_size 128k;
proxy_buffers 4 256k;
proxy_busy_buffers_size 256k;
