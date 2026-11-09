use crate::pdf_optimize::{read_small_pdf, verify_pdf_round_trip, MAX_PDF_INPUT};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId};
use printer_app_r_geometry::page_ranges::page_groups;
use serde::de::DeserializeOwned;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::io::{self, Read, Write};

const MAX_INPUT: usize = 16 * 1024 * 1024;
const MAX_OUTPUT: usize = 32 * 1024 * 1024;
const MAX_PAGES: usize = 1024;
const MAX_OBJECTS: usize = 100_000;

#[derive(Deserialize)]
#[serde(tag = "operation", rename_all = "lowercase")]
enum Request {
    Merge {
        sizes: Vec<usize>,
    },
    Split {
        size: usize,
        ranges: String,
        every: bool,
        #[serde(rename = "maxOutputBytes")]
        max_output_bytes: usize,
    },
}

/// Frame: u32 LE header length, UTF-8 request, then the original PDF bytes.
pub fn read_pdf_frame<T: DeserializeOwned>(
    mut input: impl Read,
    max_header: usize,
    max_input: usize,
) -> io::Result<Option<(T, Vec<u8>)>> {
    let mut header_size = [0; 4];
    input.read_exact(&mut header_size)?;
    let header_size = u32::from_le_bytes(header_size) as usize;
    if header_size == 0 || header_size > max_header {
        return Ok(None);
    }
    let mut header = vec![0; header_size];
    input.read_exact(&mut header)?;
    let Ok(request) = serde_json::from_slice::<T>(&header) else {
        return Ok(None);
    };
    let mut bytes = Vec::new();
    input.take((max_input + 1) as u64).read_to_end(&mut bytes)?;
    Ok((bytes.len() <= max_input).then_some((request, bytes)))
}

pub fn rebuild_from_stdin(input: impl Read, mut output: impl Write) -> io::Result<()> {
    let Some((request, bytes)) = read_pdf_frame::<Request>(input, 16_384, MAX_INPUT)? else {
        return Ok(());
    };
    let Some(files) = rebuild(request, &bytes) else {
        return Ok(());
    };
    output.write_all(&(files.len() as u32).to_le_bytes())?;
    for file in files {
        output.write_all(&(file.len() as u32).to_le_bytes())?;
        output.write_all(&file)?;
    }
    output.flush()
}

fn rebuild(request: Request, bytes: &[u8]) -> Option<Vec<Vec<u8>>> {
    match request {
        Request::Merge { sizes } => {
            if !(2..=32).contains(&sizes.len())
                || sizes.iter().any(|&size| size == 0 || size > MAX_PDF_INPUT)
                || sizes.iter().sum::<usize>() != bytes.len()
            {
                return None;
            }
            let mut offset = 0;
            let mut result = PageWriter::new();
            for size in sizes {
                let source = read_page_source(&bytes[offset..offset + size])?;
                offset += size;
                let pages: Vec<_> = source.get_pages().into_values().collect();
                result.append(&source, &pages)?;
            }
            Some(vec![result.finish(MAX_OUTPUT)?])
        }
        Request::Split {
            size,
            ranges,
            every,
            max_output_bytes,
        } => {
            if size != bytes.len() || max_output_bytes == 0 {
                return None;
            }
            let source = read_page_source(bytes)?;
            let pages: Vec<_> = source.get_pages().into_values().collect();
            if pages.len() > MAX_PAGES {
                return None;
            }
            let groups = if every {
                (0..pages.len()).map(|page| vec![page]).collect()
            } else {
                page_groups(&ranges, pages.len())?
            };
            if groups.iter().map(Vec::len).sum::<usize>() > MAX_PAGES {
                return None;
            }
            let mut remaining = MAX_OUTPUT.min(max_output_bytes);
            let mut files = Vec::new();
            for group in groups {
                let selected: Vec<_> = group.into_iter().map(|i| pages[i]).collect();
                let mut result = PageWriter::new();
                result.append(&source, &selected)?;
                let output = result.finish(remaining)?;
                remaining -= output.len();
                files.push(output);
            }
            Some(files)
        }
    }
}

fn read_page_source(bytes: &[u8]) -> Option<Document> {
    let source = read_small_pdf(bytes)?;
    let catalog = source.catalog().ok()?;
    // Page-copying can change the meaning of these document-level references.
    let unsupported: &[&[u8]] = &[
        b"AcroForm",
        b"OCProperties",
        b"StructTreeRoot",
        b"Names",
        b"Outlines",
        b"OutputIntents",
        b"Dests",
        b"PageLabels",
    ];
    (!unsupported.iter().any(|key| catalog.has(key))).then_some(source)
}

struct PageWriter {
    output: Document,
    pages_root: ObjectId,
    pages: Vec<ObjectId>,
}

impl PageWriter {
    fn new() -> Self {
        let mut output = Document::with_version("1.7");
        let pages_root = output.new_object_id();
        Self {
            output,
            pages_root,
            pages: Vec::new(),
        }
    }

    fn append(&mut self, source: &Document, pages: &[ObjectId]) -> Option<()> {
        if self.pages.len() + pages.len() > MAX_PAGES {
            return None;
        }
        let mut copier = ObjectCopier {
            source,
            output: &mut self.output,
            ids: HashMap::new(),
        };
        for id in pages {
            copier.ids.insert(*id, copier.output.new_object_id());
        }
        for id in pages {
            let mut page = source.get_dictionary(*id).ok()?.clone();
            for key in [b"MediaBox".as_slice(), b"CropBox", b"Resources", b"Rotate"] {
                if !page.has(key) {
                    if let Some(value) = inherited(source, *id, key)? {
                        page.set(key, value);
                    }
                }
            }
            if !page.has(b"MediaBox") {
                return None;
            }
            page.remove(b"Parent");
            let mut page = copier.dictionary(&page, 0)?;
            page.set("Parent", self.pages_root);
            let target = copier.ids[id];
            copier
                .output
                .objects
                .insert(target, Object::Dictionary(page));
            self.pages.push(target);
        }
        Some(())
    }

    fn finish(mut self, limit: usize) -> Option<Vec<u8>> {
        self.output.objects.insert(
            self.pages_root,
            Object::Dictionary(dictionary! {
                "Type" => "Pages", "Count" => self.pages.len() as i64,
                "Kids" => self.pages.iter().copied().map(Object::Reference).collect::<Vec<_>>(),
            }),
        );
        let catalog = self
            .output
            .add_object(dictionary! { "Type" => "Catalog", "Pages" => self.pages_root });
        self.output.trailer.set("Root", catalog);
        let mut bytes = Vec::new();
        self.output.save_modern(&mut bytes).ok()?;
        (bytes.len() <= limit && verify_pdf_round_trip(&self.output, &bytes)).then_some(bytes)
    }
}

fn inherited(source: &Document, mut id: ObjectId, key: &[u8]) -> Option<Option<Object>> {
    let mut visited = HashSet::new();
    loop {
        if !visited.insert(id) || visited.len() > 64 {
            return None;
        }
        let node = source.get_dictionary(id).ok()?;
        if let Ok(value) = node.get(key) {
            return Some(Some(value.clone()));
        }
        match node.get(b"Parent") {
            Ok(parent) => id = parent.as_reference().ok()?,
            Err(_) => return Some(None),
        }
    }
}

struct ObjectCopier<'a> {
    source: &'a Document,
    output: &'a mut Document,
    ids: HashMap<ObjectId, ObjectId>,
}

impl ObjectCopier<'_> {
    fn dictionary(&mut self, source: &Dictionary, depth: usize) -> Option<Dictionary> {
        let mut result = Dictionary::new();
        for (key, value) in source.iter() {
            result.set(key.clone(), self.copy(value, depth + 1)?);
        }
        Some(result)
    }

    fn copy(&mut self, source: &Object, depth: usize) -> Option<Object> {
        if depth > 96 {
            return None;
        }
        match source {
            Object::Array(items) => Some(Object::Array(
                items
                    .iter()
                    .map(|item| self.copy(item, depth + 1))
                    .collect::<Option<_>>()?,
            )),
            Object::Dictionary(dict) => self.dictionary(dict, depth).map(Object::Dictionary),
            Object::Stream(stream) => {
                let mut copied = stream.clone();
                copied.dict = self.dictionary(&stream.dict, depth)?;
                Some(Object::Stream(copied))
            }
            Object::Reference(id) => {
                if let Some(target) = self.ids.get(id) {
                    return Some(Object::Reference(*target));
                }
                if self.output.max_id as usize >= MAX_OBJECTS {
                    return None;
                }
                let item = self.source.objects.get(id)?;
                if item
                    .type_name()
                    .is_ok_and(|name| matches!(name, b"Page" | b"Pages" | b"Catalog"))
                {
                    return None;
                }
                let target = self.output.new_object_id();
                self.ids.insert(*id, target);
                let copied = self.copy(item, depth + 1)?;
                self.output.objects.insert(target, copied);
                Some(Object::Reference(target))
            }
            scalar => Some(scalar.clone()),
        }
    }
}
