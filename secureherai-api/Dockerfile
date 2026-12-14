FROM eclipse-temurin:21-jre

WORKDIR /app
RUN install -d -o 10001 -g 10001 /app/data/media
COPY target/secureherai-api-*.jar /app/secureherai-api.jar

USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/secureherai-api.jar"]
