use lopdf::{Document, LoadOptions, Object};

pub const MAX_PDF_INPUT: usize = 8 * 1024 * 1024;

/// Re-encode valid, unsigned PDFs without replacing their document objects.
/// The caller keeps its established encoder for unsupported inputs.
pub fn optimize_lossless(input: &[u8]) -> Option<Vec<u8>> {
    let mut pdf = read_small_pdf(input)?;
    pdf.compress();
    let mut output = Vec::new();
    pdf.save_modern(&mut output).ok()?;
    if output.len() >= input.len() {
        return None;
    }
    verify_pdf_round_trip(&pdf, &output).then_some(output)
}

fn options() -> LoadOptions {
    LoadOptions {
        strict: true,
        max_decompressed_size: Some(32 * 1024 * 1024),
        ..LoadOptions::default()
    }
}

pub fn read_small_pdf(input: &[u8]) -> Option<Document> {
    if input.len() > MAX_PDF_INPUT {
        return None;
    }
    let pdf = Document::load_mem_with_options(input, options()).ok()?;
    if pdf.is_encrypted()
        || pdf.catalog().ok()?.has(b"Perms")
        || pdf.objects.values().any(|object| {
            object
                .as_dict()
                .is_ok_and(|dict| dict.has(b"ByteRange") || dict.has_type(b"Sig"))
        })
    {
        return None;
    }
    let pages = pdf.get_pages();
    if pages.is_empty() || pages.len() > 5000 {
        return None;
    }

    Some(pdf)
}

pub fn verify_pdf_round_trip(pdf: &Document, output: &[u8]) -> bool {
    let Ok(verified) = Document::load_mem_with_options(output, options()) else {
        return false;
    };
    if verified.get_pages() != pdf.get_pages()
        || pdf.trailer.get(b"Root").ok() != verified.trailer.get(b"Root").ok()
        || pdf.trailer.get(b"Info").ok() != verified.trailer.get(b"Info").ok()
    {
        return false;
    }
    for (id, object) in &pdf.objects {
        if object
            .type_name()
            .is_ok_and(|name| matches!(name, b"ObjStm" | b"XRef" | b"Linearized"))
        {
            continue;
        }
        let Some(loaded) = verified.objects.get(id) else {
            return false;
        };
        let same = match (object, loaded) {
            (Object::Stream(a), Object::Stream(b)) => a.dict == b.dict && a.content == b.content,
            (a, b) => a == b,
        };
        if !same {
            return false;
        }
    }
    true
}
