package com.secureherai.secureherai_api.service;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AreaActivityServiceTest {
    @Test
    void repeatedMapLoadsReuseOnlyScoredZones() {
        var db = mock(JdbcTemplate.class);
        var known = new AreaActivityService.Activity(2370, 9041, "YELLOW", 4.0, false);
        var unknown = new AreaActivityService.Activity(2371, 9041, "UNKNOWN", null, false);
        when(db.query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<AreaActivityService.Activity>>any(),
                any(Object[].class))).thenReturn(List.of(known, unknown));
        var service = new AreaActivityService(db);
        var zones = service.zones();
        assertEquals(List.of(known), zones);
        assertSame(zones, service.zones());
        assertThrows(UnsupportedOperationException.class, zones::clear);
        verify(db).query(anyString(), any(RowMapper.class), any(Object[].class));
    }
}
