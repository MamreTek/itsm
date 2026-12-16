package desk;

import static desk.Desk.*;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sun.net.httpserver.*;
import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.concurrent.Executors;

public final class Main {
  static void send(HttpExchange x, int status, String type, byte[] bytes) throws IOException {
    var h = x.getResponseHeaders();
    h.set("Content-Type", type);
    h.set("Cache-Control", "no-store");
    h.set("X-Content-Type-Options", "nosniff");
    h.set(
        "Content-Security-Policy",
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src"
            + " 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    x.sendResponseHeaders(status, bytes.length);
    try (var out = x.getResponseBody()) {
      out.write(bytes);
    }
  }

  static void serve(Desk desk, HttpExchange x, int port) throws IOException {
    var path = x.getRequestURI().getPath();
    var headers = x.getRequestHeaders();
    String host = headers.getFirst("Host"), origin = headers.getFirst("Origin");
    var result = obj().put("requestId", UUID.randomUUID().toString());
    int status = 200;
    try {
      if (!("127.0.0.1:" + port).equals(host)
          || (origin != null && !origin.equals("http://" + host))) {
        send(x, 403, "text/plain", new byte[0]);
        return;
      }
      if ("GET".equals(x.getRequestMethod())) {
        if (path.equals("/api/v1/state")) result.set("data", desk.state());
        else {
          var file = Path.of("dist", path.equals("/") ? "index.html" : path);
          if ((!path.equals("/") && !path.matches("/assets/[a-zA-Z0-9_.-]+"))
              || !Files.isRegularFile(file)) {
            send(x, 404, "text/plain", new byte[0]);
            return;
          }
          String type =
              path.endsWith(".js")
                  ? "application/javascript"
                  : path.endsWith(".css")
                      ? "text/css"
                      : path.equals("/") ? "text/html; charset=utf-8" : "application/octet-stream";
          send(x, 200, type, Files.readAllBytes(file));
          return;
        }
      } else if ("POST".equals(x.getRequestMethod())
          && path.startsWith("/api/v1/")
          && "application/json".equals(headers.getFirst("Content-Type"))) {
        byte[] input = x.getRequestBody().readNBytes(600001);
        Model.require(input.length <= 600000, "请求过大");
        var body = JSON.readTree(input);
        Model.require(body instanceof ObjectNode, "需要 JSON 对象");
        var command = path.substring("/api/v1/".length());
        if (command.equals("validate")) {
          Desk.validate(desk.read(), body.path("draft"));
          result.put("data", "ok");
        } else result.put("data", desk.write(command, (ObjectNode) body));
      } else {
        status = 405;
        result.put("error", "请使用受支持的 JSON 接口");
      }
    } catch (Exception e) {
      Throwable root = e;
      while (root.getCause() != null
          && !(root instanceof IllegalArgumentException || root instanceof Conflict))
        root = root.getCause();
      if (root instanceof Conflict) {
        status = 409;
        result.put("error", root.getMessage());
      } else if (root instanceof IllegalArgumentException
          || root instanceof DateTimeParseException
          || e instanceof com.fasterxml.jackson.core.JsonProcessingException) {
        status = 422;
        result.put(
            "error", root instanceof IllegalArgumentException ? root.getMessage() : "请检查输入格式");
      } else {
        status = 500;
        result.put("error", "引擎请求失败，请核对当前状态后重试");
        System.err.println(result.get("requestId") + " " + e.getClass().getSimpleName());
      }
    }
    send(x, status, "application/json; charset=utf-8", JSON.writeValueAsBytes(result));
  }

  public static void main(String[] args) throws Exception {
    int port = Integer.parseInt(System.getenv().getOrDefault("ITSM_PORT", "5195"));
    var location = System.getenv().getOrDefault("ITSM_DB", "./runtime/desk");
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 20);
    var desk = new Desk("jdbc:h2:file:" + location + ";DB_CLOSE_ON_EXIT=FALSE");
    server.createContext("/", x -> serve(desk, x, port));
    var pool = Executors.newFixedThreadPool(6);
    server.setExecutor(pool);
    Runtime.getRuntime()
        .addShutdownHook(
            new Thread(
                () -> {
                  server.stop(1);
                  pool.shutdown();
                  desk.close();
                }));
    server.start();
    System.out.println("ITSM http://127.0.0.1:" + port + "/");
  }
}
