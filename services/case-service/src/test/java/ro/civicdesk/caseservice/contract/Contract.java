package ro.civicdesk.caseservice.contract;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * A contract between two services, read from the repository's {@code contracts} folder (ADR 0022).
 * The consumer test serves its example responses; the provider test replays its requests.
 */
public record Contract(String consumer, String provider, List<Interaction> interactions) {

    public record Interaction(String id, String description, String state, Request request, Response response) { }

    public record Request(String method, String path, String user, JsonNode body) { }

    public record Response(int status, JsonNode body) { }

    public static final JsonMapper JSON = JsonMapper.builder().build();

    public static Contract load(String fileName) {
        return JSON.readValue(contractsDirectory().resolve(fileName).toFile(), Contract.class);
    }

    public Interaction interaction(String id) {
        return interactions.stream().filter(i -> i.id().equals(id)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("No interaction " + id + " in the contract"));
    }

    /** Replaces {@code {name}} placeholders with the values a provider state created. */
    public static String fill(String text, Map<String, String> values) {
        String result = text;
        for (Map.Entry<String, String> value : values.entrySet()) {
            result = result.replace("{" + value.getKey() + "}", value.getValue());
        }
        return result;
    }

    public static JsonNode fill(JsonNode json, Map<String, String> values) {
        return JSON.readTree(fill(json.toString(), values));
    }

    /**
     * Differences between an example body and an actual one: every field of the example must be present
     * with the same JSON type; array elements must all match the first example element. Extra fields are fine.
     */
    public static List<String> mismatches(JsonNode example, JsonNode actual) {
        List<String> found = new ArrayList<>();
        compare("$", example, actual, found);
        return found;
    }

    private static void compare(String path, JsonNode example, JsonNode actual, List<String> found) {
        if (actual == null || actual.isMissingNode()) {
            found.add(path + " is missing");
            return;
        }
        if (example.getNodeType() != actual.getNodeType()) {
            found.add(path + " should be " + example.getNodeType() + " but is " + actual.getNodeType());
            return;
        }
        if (example.isObject()) {
            for (Map.Entry<String, JsonNode> field : example.properties()) {
                compare(path + "." + field.getKey(), field.getValue(), actual.get(field.getKey()), found);
            }
        } else if (example.isArray() && !example.isEmpty()) {
            if (actual.isEmpty()) {
                found.add(path + " is empty");
            }
            for (int i = 0; i < actual.size(); i++) {
                compare(path + "[" + i + "]", example.get(0), actual.get(i), found);
            }
        }
    }

    private static Path contractsDirectory() {
        for (Path dir = Path.of("").toAbsolutePath(); dir != null; dir = dir.getParent()) {
            Path contracts = dir.resolve("contracts");
            if (Files.isDirectory(contracts)) {
                return contracts;
            }
        }
        throw new IllegalStateException("No contracts folder above " + Path.of("").toAbsolutePath());
    }
}
