package ro.civicdesk.caseservice.common;

/** A text in the two UI languages. */
public record LocalizedText(String ro, String en) {

    public boolean isComplete() {
        return ro != null && !ro.isBlank() && en != null && !en.isBlank();
    }
}
