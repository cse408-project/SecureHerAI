package com.secureherai.secureherai_api.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import javax.imageio.ImageIO;

import static org.junit.jupiter.api.Assertions.*;

class LocalDocumentOcrTest {
    @Test void readsLabelledFieldsAndRejectsAmbiguousNumbers() {
        var fields=LocalDocumentOcr.parse("Name: Example Person\nDate of Birth: 26 Mar 1998\nID No: \u09e6\u09e7\u09e8\u09e9 \u09ea\u09eb\u09ec \u09ed\u09ee\u09ef");
        assertEquals("0123456789",fields.nid());
        assertEquals("0123456789", LocalDocumentOcr.parse("ID No.: 0123 456 789").nid());
        assertEquals("0123456789", NidScanner.normalizeNumber("০১২৩-৪৫৬ ৭৮৯"));
        assertEquals("1998-03-26",fields.dateOfBirth());
        assertEquals("Example Person",fields.name());
        assertEquals("", LocalDocumentOcr.parse("NID: 1234567890\nNID: 1111111111").nid());
        assertEquals("", LocalDocumentOcr.parse("NID: 123456789O").nid());
        assertEquals("", LocalDocumentOcr.parse("DOB: 31/02/2001").dateOfBirth());
        var staff=LocalDocumentOcr.parse("Badge ID: PT-123\nService: Medical\nBranch: Test Clinic");
        assertEquals("PT-123",staff.badgeNumber());
        assertEquals("Medical",staff.service());
        assertEquals("Test Clinic",staff.branch());
    }

    @Test void disabledOrMissingWorkerLeavesReviewManual() {
        assertFalse(new LocalDocumentOcr(false,"ocr").enabled());
        assertFalse(new LocalDocumentOcr(true,"missing").read(new byte[0],"image/png").available());
    }

    @Test @EnabledIfSystemProperty(named="ocr.integration",matches="true")
    void runsInstalledCpuWorker() throws Exception {
        var ocr=new LocalDocumentOcr(true,"ocr");
        assertTrue(ocr.enabled());
        var card=new BufferedImage(960,230,BufferedImage.TYPE_INT_RGB);
        var g=card.createGraphics();
        g.setColor(Color.WHITE);
        g.fillRect(0,0,960,230);
        g.setColor(Color.BLACK);
        g.setFont(new Font("Arial",Font.PLAIN,44));
        g.drawString("Name: Sample Person",30,60);
        g.drawString("NID: 1234567890",30,130);
        g.drawString("Badge: 12345",30,200);
        g.dispose();
        var out=new ByteArrayOutputStream();
        ImageIO.write(card,"png",out);
        var fields=ocr.read(out.toByteArray(),"image/png");
        assertEquals("1234567890",fields.nid());
        assertEquals("12345",fields.badgeNumber());
    }
}
