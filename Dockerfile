# Static site served by nginx. Only the public files are copied in (see .dockerignore).
FROM nginx:1.27-alpine
COPY . /usr/share/nginx/html
RUN mv /usr/share/nginx/html/nginx.conf /etc/nginx/conf.d/default.conf
