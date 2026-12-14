package com.secureherai.secureherai_api.controller;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.*;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class DistrictArchiveController {
    private final JdbcTemplate db;
    private static final String SOURCE = "10.17632/7pmk97ffcs.1";

    public record Decision(@NotNull @PositiveOrZero Integer revision,
                           @NotNull State state, @Min(5) @Max(99999) Integer records) {}
    public enum State { PUBLISHED, WITHDRAWN, STAGED, REMOVED }
    public record Feedback(@NotBlank @Size(max=500) String note) {}

    @PostMapping("/admin/archive/import")
    @Transactional(rollbackFor=IOException.class)
    public Map<String,Integer> stage() throws IOException {
        var csv = new ClassPathResource("historical/districts.csv").getContentAsString(StandardCharsets.UTF_8);
        var lines = csv.lines().skip(1).sorted().toList();
        var ids = new HashSet<UUID>();
        int changes = 0;
        for (String line : lines) {
            String[] parts = line.split(",",-1);
            if (parts.length != 3 || !parts[0].matches("[A-Za-z ']{2,60}")) throw new IOException("Invalid district file");
            UUID id = UUID.nameUUIDFromBytes((SOURCE+"|"+parts[0]+"|"+parts[1]).getBytes(StandardCharsets.UTF_8));
            if (!ids.add(id)) throw new IOException("Duplicate district period");
            int count = Integer.parseInt(parts[2]);
            changes += db.update("""
                insert into district_archive(id,district,period,source_count,records) values(?,?,?,?,?)
                on conflict (id) do update set source_count=excluded.source_count,records=excluded.records,
                    state='STAGED',revision=district_archive.revision+1,reviewed_by=null,reviewed_at=null
                where district_archive.source_count<>excluded.source_count and district_archive.state<>'REMOVED'
                """, id,parts[0],parts[1],count,count);
        }
        if (ids.isEmpty()) throw new IOException("Empty district file");
        for (UUID old : db.queryForList("select id from district_archive where state in ('PUBLISHED','STAGED') and length(period)=9",UUID.class)) {
            if (!ids.contains(old)) db.update("update district_archive set state='WITHDRAWN',revision=revision+1 where id=?",old);
        }
        return Map.of("changed",changes);
    }

    @GetMapping("/archive")
    public List<Map<String,Object>> published(Principal principal) {
        return db.queryForList("""
            select a.id,a.district,a.period,a.records,a.reviewed_at as "reviewedAt",
                exists(select 1 from district_feedback f where f.entry_id=a.id and f.author=?) as "sent"
            from district_archive a where a.state='PUBLISHED' order by a.district,a.period
            """, UUID.fromString(principal.getName()));
    }

    @GetMapping("/admin/archive")
    public List<Map<String,Object>> preview() {
        return db.query("""
            select a.id,a.district,a.period,a.records,a.source_count as "sourceCount",a.state,a.revision,
                a.reviewed_at as "reviewedAt",array(select note from district_feedback f where f.entry_id=a.id
                    order by f.created_at desc) as feedback
            from district_archive a where state<>'REMOVED' order by a.district,a.period
            """, (rs,i) -> {
                Map<String,Object> row=new LinkedHashMap<>();
                for (int c=1;c<=8;c++) row.put(rs.getMetaData().getColumnLabel(c),rs.getObject(c));
                row.put("feedback",rs.getArray(9).getArray());
                return row;
            });
    }

    @PutMapping("/admin/archive/{id}")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void decide(Principal principal,@PathVariable UUID id,@Valid @RequestBody Decision request) {
        if (request.records()!=null && request.state()!=State.STAGED)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Stage changes for review first.");
        int changed=db.update("""
            update district_archive set state=?,records=coalesce(?,records),revision=revision+1,
                reviewed_by=?,reviewed_at=now() where id=? and revision=? and state<>'REMOVED'
            """,request.state().name(),request.records(),UUID.fromString(principal.getName()),id,request.revision());
        if (changed==0) throw new ResponseStatusException(HttpStatus.CONFLICT,"Refresh the district review.");
        if (request.state()!=State.PUBLISHED) db.update("delete from district_links where entry_id=?",id);
        if (request.state()==State.REMOVED) db.update("delete from district_feedback where entry_id=?",id);
    }

    @PostMapping("/archive/{id}/feedback")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void feedback(Principal principal,@PathVariable UUID id,@Valid @RequestBody Feedback request) {
        publishedEntry(id);
        db.update("""
            insert into district_feedback(entry_id,author,note) values(?,?,?)
            on conflict(entry_id,author) do update set note=excluded.note,created_at=now()
            """,id,UUID.fromString(principal.getName()),request.note().strip());
    }

    @DeleteMapping("/admin/archive/{id}/feedback")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resolve(@PathVariable UUID id) {
        db.update("delete from district_feedback where entry_id=?",id);
    }

    @GetMapping("/archive/report/{report}")
    public Map<String,Object> linked(Principal principal,@PathVariable UUID report) {
        return db.queryForList("""
            select a.id,a.district,a.period from district_links l join district_archive a on a.id=l.entry_id
            join incident_reports r on r.id=l.report_id and r.user_id=l.owner_id
            where l.report_id=? and l.owner_id=? and a.state='PUBLISHED'
            """,report,UUID.fromString(principal.getName())).stream().findFirst().orElse(Map.of());
    }

    @PutMapping("/archive/report/{report}/{id}")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void link(Principal principal,@PathVariable UUID report,@PathVariable UUID id) {
        UUID owner=UUID.fromString(principal.getName());
        if (db.queryForList("select id from incident_reports where id=? and user_id=? for update",report,owner).isEmpty())
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        publishedEntry(id);
        db.update("""
            insert into district_links(report_id,owner_id,entry_id) values (?,?,?)
            on conflict(report_id) do update set entry_id=excluded.entry_id,owner_id=excluded.owner_id
            """,report,owner,id);
    }

    @DeleteMapping("/archive/report/{report}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unlink(Principal principal,@PathVariable UUID report) {
        db.update("delete from district_links where report_id=? and owner_id=?",report,UUID.fromString(principal.getName()));
    }

    private void publishedEntry(UUID id) {
        if (db.queryForList("select id from district_archive where id=? and state='PUBLISHED' for share",id).isEmpty())
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }
}
