FROM mysql:8.4
COPY database/init_query.sql /docker-entrypoint-initdb.d/01-schema.sql
CMD ["--default-time-zone=+07:00", "--event-scheduler=ON", "--log-bin-trust-function-creators=ON"]
