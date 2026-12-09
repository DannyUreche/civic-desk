package ro.civicdesk.caseservice.casefile;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Year;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.support.TransactionTemplate;

import ro.civicdesk.caseservice.IntegrationTest;

class RegistrationNumberGeneratorTest extends IntegrationTest {

    @Autowired
    private RegistrationNumberGenerator generator;

    @Autowired
    private TransactionTemplate transactions;

    private long numberPart(String registrationNumber) {
        return Long.parseLong(registrationNumber.substring(registrationNumber.lastIndexOf('-') + 1));
    }

    @Test
    void concurrentSubmissionsGetUniqueConsecutiveNumbers() throws Exception {
        int threads = 16;
        Set<String> numbers = ConcurrentHashMap.newKeySet();
        CountDownLatch start = new CountDownLatch(1);
        List<Future<?>> futures = new ArrayList<>();

        try (ExecutorService pool = Executors.newFixedThreadPool(threads)) {
            for (int i = 0; i < threads; i++) {
                futures.add(pool.submit(() -> {
                    start.await();
                    numbers.add(transactions.execute(status -> generator.next()));
                    return null;
                }));
            }
            start.countDown(); // all threads hit the counter at the same time
            for (Future<?> f : futures) {
                f.get();
            }
        }

        assertThat(numbers).hasSize(threads)
                .allMatch(n -> n.matches("CD-" + Year.now().getValue() + "-\\d{6}"));
        List<Long> values = numbers.stream().map(this::numberPart).sorted().toList();
        assertThat(values.getLast() - values.getFirst()).isEqualTo(threads - 1); // no gaps
    }

    @Test
    void rolledBackSubmissionDoesNotLeaveAGap() {
        String before = transactions.execute(status -> generator.next());

        transactions.executeWithoutResult(status -> {
            generator.next();
            status.setRollbackOnly(); // e.g. the submission failed after taking a number
        });

        String after = transactions.execute(status -> generator.next());
        assertThat(numberPart(after)).isEqualTo(numberPart(before) + 1);
    }
}
