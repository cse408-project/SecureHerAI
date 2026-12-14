package com.secureherai.secureherai_api.service;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import javax.imageio.ImageIO;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.concurrent.Semaphore;

public final class PdfPreviews {
    private static final Semaphore WORKERS = new Semaphore(2);
    private static final int MAX_PREVIEW_PAGES = 100;

    private PdfPreviews() {}

    public static int count(byte[] contents) {
        try (var document = Loader.loadPDF(contents)) {
            return Math.min(MAX_PREVIEW_PAGES, document.getNumberOfPages());
        } catch (IOException | IllegalArgumentException unreadable) {
            return 0;
        }
    }

    public static byte[] page(byte[] contents, int page) throws IOException {
        if (page < 1 || page > MAX_PREVIEW_PAGES) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        if (!WORKERS.tryAcquire()) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "PDF preview is busy.");
        try (var document = Loader.loadPDF(contents)) {
            if (page > document.getNumberOfPages()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            var crop = document.getPage(page - 1).getCropBox();
            float scale = Math.min(2f, 1600f / Math.max(crop.getWidth(), crop.getHeight()));
            if (!Float.isFinite(scale) || scale <= 0 || crop.getWidth() <= 0 || crop.getHeight() <= 0) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT, "The PDF page cannot be previewed.");
            }
            var renderer = new PDFRenderer(document);
            renderer.setSubsamplingAllowed(true);
            var output = new ByteArrayOutputStream();
            ImageIO.write(renderer.renderImage(page - 1, scale, ImageType.RGB), "PNG", output);
            return output.toByteArray();
        } catch (IOException | IllegalArgumentException unreadable) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT, "The PDF page cannot be previewed.");
        } finally {
            WORKERS.release();
        }
    }
}
