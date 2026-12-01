import { describe, expect, it } from "vitest";

import {
  contentMatchesType,
  looksLikePicture,
  looksLikeRecording,
} from "../functions/content-sniff.function";

/*
 * ACA-2218 (security finding F-15): the declared type is checked against the file's magic bytes.
 */
const pad = (head: Buffer | number[]) =>
  Buffer.concat([Buffer.isBuffer(head) ? head : Buffer.from(head), Buffer.alloc(64, 0x20)]);
const ftyp = (brand: string) =>
  pad(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from(`ftyp${brand}`, "latin1")]));

const JPEG = pad([0xff, 0xd8, 0xff, 0xe0]);
const PNG = pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP = pad(Buffer.from("RIFF\x10\x00\x00\x00WEBPVP8 ", "latin1"));
const HEIC = ftyp("heic");
const PDF = pad(Buffer.from("%PDF-1.7\n"));
const HTML = pad(Buffer.from("<!doctype html><script>alert(1)</script>"));
const EXE = pad(Buffer.from("MZ\x90\x00", "latin1"));
const ZIP = pad(Buffer.from("PK\x03\x04", "latin1"));

describe("content sniffing (ACA-2218)", () => {
  it("knows each picture format, and nothing else is a picture", () => {
    for (const b of [JPEG, PNG, WEBP, HEIC, ftyp("mif1")]) expect(looksLikePicture(b)).toBe(true);
    for (const b of [PDF, HTML, EXE, ZIP, ftyp("isom"), Buffer.alloc(0)])
      expect(looksLikePicture(b)).toBe(false);
  });

  it("knows each voice note container", () => {
    const recordings = [
      ftyp("M4A "),
      pad(Buffer.from("ID3\x04", "latin1")),
      pad([0xff, 0xfb, 0x90, 0x00]), // MP3 frame
      pad([0xff, 0xf1, 0x50, 0x80]), // AAC ADTS
      pad(Buffer.from("ADIF")),
      pad([0x1a, 0x45, 0xdf, 0xa3]), // WebM
      pad(Buffer.from("OggS")),
    ];
    for (const b of recordings) expect(looksLikeRecording(b)).toBe(true);
    for (const b of [PDF, HTML, EXE, PNG, pad([0xff, 0xe8, 0, 0]), Buffer.alloc(1, 0xff)])
      expect(looksLikeRecording(b)).toBe(false);
  });

  it("refuses bytes that are not what the declared type says", () => {
    expect(contentMatchesType("application/pdf", PDF)).toBe(true);
    expect(contentMatchesType("application/pdf", HTML)).toBe(false);
    expect(contentMatchesType("application/pdf", PNG)).toBe(false);
    expect(contentMatchesType("image/png", PNG)).toBe(true);
    expect(contentMatchesType("image/png", HTML)).toBe(false);
    expect(contentMatchesType("image/jpeg", EXE)).toBe(false);
    expect(contentMatchesType("image/webp", PDF)).toBe(false);
    expect(contentMatchesType("audio/mpeg", HTML)).toBe(false);
    expect(contentMatchesType("audio/webm", pad([0x1a, 0x45, 0xdf, 0xa3]))).toBe(true);
    // A type no upload slot admits is refused, whatever the bytes.
    expect(contentMatchesType("text/html", HTML)).toBe(false);
    expect(contentMatchesType("application/octet-stream", PDF)).toBe(false);
  });

  it("accepts any picture for a declared picture type (an iPhone HEIC labelled JPEG)", () => {
    expect(contentMatchesType("image/jpeg", HEIC)).toBe(true);
    expect(contentMatchesType("image/heic", JPEG)).toBe(true);
  });

  it("leaves SVG to the sanitiser and video parts to the analysis worker", () => {
    expect(contentMatchesType("image/svg+xml", HTML)).toBe(true);
    expect(contentMatchesType("video/mp4", Buffer.alloc(32))).toBe(true);
  });

  it("finds a PDF marker after a little junk, not one deep in the file", () => {
    expect(contentMatchesType("application/pdf", Buffer.concat([Buffer.from("\n\n"), PDF]))).toBe(
      true,
    );
    expect(
      contentMatchesType("application/pdf", Buffer.concat([Buffer.alloc(2000, 0x20), PDF])),
    ).toBe(false);
  });
});
