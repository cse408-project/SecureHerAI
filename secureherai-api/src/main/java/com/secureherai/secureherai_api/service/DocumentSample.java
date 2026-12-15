package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.Responder;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.Font;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.LocalDate;
import java.util.Map;

public enum DocumentSample {
    NID, STAFF;

    byte[] image() throws IOException {
        var image = new BufferedImage(960, 520, BufferedImage.TYPE_INT_RGB);
        var graphics = image.createGraphics();
        try {
            graphics.setColor(Color.WHITE);
            graphics.fillRect(0, 0, image.getWidth(), image.getHeight());
            graphics.setColor(Color.BLACK);
            graphics.setFont(new Font("SansSerif", Font.BOLD, 32));
            graphics.drawString(this == NID ? "Bangladesh National ID - SYNTHETIC SAMPLE"
                    : "Staff credential - SYNTHETIC SAMPLE", 30, 75);
            graphics.drawString("Name: Fixture Person", 30, 160);
            if (this == NID) {
                graphics.drawString("Date of Birth: 26 Mar 1998", 30, 240);
                graphics.drawString("NID: 1234567890", 30, 320);
            } else {
                graphics.drawString("Badge number: DEMO-82", 30, 240);
                graphics.drawString("Service: Medical", 30, 320);
                graphics.drawString("Branch: Sample Branch", 30, 400);
            }
        } finally {
            graphics.dispose();
        }
        var png = new ByteArrayOutputStream();
        ImageIO.write(image, "png", png);
        return png.toByteArray();
    }

    Map<String, Boolean> matches(NidScanner.Fields fields) {
        if (this == NID)
            return DocumentMatch.identity(fields, "Fixture Person", LocalDate.of(1998, 3, 26), "1234567890");
        var sample = new ResponderApplicationService.Application(null, Responder.ResponderType.MEDICAL,
                "DEMO-82", "Sample Branch", null, null, null, "PENDING", null, null);
        return DocumentMatch.credential(fields, sample, "Fixture Person");
    }
}
