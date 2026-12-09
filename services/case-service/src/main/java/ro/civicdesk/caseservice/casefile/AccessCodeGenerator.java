package ro.civicdesk.caseservice.casefile;

import java.security.SecureRandom;

import org.springframework.stereotype.Component;

/**
 * Generates the access code that, together with the registration number, lets anyone check
 * a case's status on the public page without logging in (e.g. a relative at the counter).
 * Only a BCrypt hash is stored; the plain code is shown to the citizen once.
 */
@Component
public class AccessCodeGenerator {

    /** No 0/O, 1/I/L: easy to read aloud and to copy from paper. */
    private static final char[] ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789".toCharArray();
    private static final int LENGTH = 8;

    private final SecureRandom random = new SecureRandom();

    public String generate() {
        char[] code = new char[LENGTH];
        for (int i = 0; i < LENGTH; i++) {
            code[i] = ALPHABET[random.nextInt(ALPHABET.length)];
        }
        return new String(code);
    }
}
