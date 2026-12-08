package ro.civicdesk.caseservice.requesttype;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;

public interface RequestTypeRepository extends JpaRepository<RequestType, String> {

    List<RequestType> findByActiveTrueOrderByNameRo();

    List<RequestType> findAllByOrderByNameRo();
}
