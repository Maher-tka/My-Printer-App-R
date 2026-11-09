use crate::pdf_optimize::read_small_pdf;
use crate::pdf_pages::read_pdf_frame;
use flate2::{write::ZlibEncoder, Compression};
use serde::Deserialize;
use std::io::{self, Read, Write};

const MAX_BODY_BYTES: usize = 6 * 1024 * 1024;
const MAX_OBJECT_NUMBER: usize = 65_535;
const HEADER: &[u8] = b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n\n";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    root: (usize, u16),
    info: Option<(usize, u16)>,
    objects: Vec<(usize, u16, usize, bool)>,
    object_streams: bool,
}

struct Object<'a> {
    number: usize,
    generation: u16,
    stream: bool,
    bytes: &'a [u8],
}

pub fn encode_from_stdin(input: impl Read, mut output: impl Write) -> io::Result<()> {
    let Some((request, body)) = read_pdf_frame::<Request>(input, 384 * 1024, MAX_BODY_BYTES)?
    else {
        return Ok(());
    };
    if let Some(pdf) = encode(request, &body) {
        output.write_all(&pdf)?;
    }
    output.flush()
}

fn encode(request: Request, body: &[u8]) -> Option<Vec<u8>> {
    let max_number = request.objects.last()?.0;
    if request.objects.len() > 8192
        || max_number > MAX_OBJECT_NUMBER
        || request
            .objects
            .iter()
            .any(|(n, g, size, _)| *n == 0 || *g == u16::MAX || *size == 0)
        || request
            .objects
            .windows(2)
            .any(|pair| pair[0].0 >= pair[1].0)
    {
        return None;
    }

    let mut offset = 0usize;
    let mut objects = Vec::new();
    for &(number, generation, size, stream) in &request.objects {
        let end = offset.checked_add(size)?;
        objects.push(Object {
            number,
            generation,
            stream,
            bytes: body.get(offset..end)?,
        });
        offset = end;
    }
    if offset != body.len() {
        return None;
    }

    let output = if request.object_streams {
        compact(&request, &objects, max_number)
    } else {
        classic(&request, &objects, max_number)
    }
    .ok()?;
    // Validate with a strict reader only. Rewriting parsed reals would lose precision.
    let verified = read_small_pdf(&output)?;
    objects
        .iter()
        .all(|object| {
            verified
                .objects
                .contains_key(&(object.number as u32, object.generation))
        })
        .then_some(output)
}

fn classic(request: &Request, objects: &[Object], max_number: usize) -> io::Result<Vec<u8>> {
    let mut output = HEADER.to_vec();
    let mut entries = Vec::new();
    for object in objects {
        entries.push(output.len());
        write_object(&mut output, object)?;
    }
    let xref_offset = output.len();
    output.extend_from_slice(b"xref\n0 1\n0000000000 65535 f \n");
    let mut start = 0;
    while start < objects.len() {
        let first = objects[start].number;
        let mut end = start + 1;
        while end < objects.len() && objects[end].number == objects[end - 1].number + 1 {
            end += 1;
        }
        writeln!(output, "{first} {}", end - start)?;
        for (object, offset) in objects[start..end].iter().zip(&entries[start..end]) {
            writeln!(output, "{offset:010} {:05} n ", object.generation)?;
        }
        start = end;
    }
    output.extend_from_slice(b"trailer\n<< ");
    write_trailer_fields(&mut output, request, max_number + 1)?;
    writeln!(output, " >>\nstartxref\n{xref_offset}\n%%EOF")?;
    Ok(output)
}

fn compact(request: &Request, objects: &[Object], max_number: usize) -> io::Result<Vec<u8>> {
    let mut output = HEADER.to_vec();
    let packable: Vec<_> = objects
        .iter()
        .filter(|object| !object.stream && object.generation == 0)
        .collect();
    let xref_number = max_number + packable.len().div_ceil(50) + 1;
    let mut entries = vec![(0u8, 0u32, 0u16); xref_number + 1];
    for object in objects
        .iter()
        .filter(|object| object.stream || object.generation != 0)
    {
        entries[object.number] = (1, output.len() as u32, object.generation);
        write_object(&mut output, object)?;
    }

    for (index, group) in packable.chunks(50).enumerate() {
        let stream_number = max_number + 1 + index;
        let mut offsets = Vec::new();
        let mut offset = 0;
        for (slot, object) in group.iter().enumerate() {
            entries[object.number] = (2, stream_number as u32, slot as u16);
            write!(offsets, "{} {offset} ", object.number)?;
            offset += object.bytes.len() + 1;
        }
        let first = offsets.len();
        let mut payload = ZlibEncoder::new(Vec::new(), Compression::default());
        payload.write_all(&offsets)?;
        for object in group {
            payload.write_all(object.bytes)?;
            payload.write_all(b"\n")?;
        }
        let payload = payload.finish()?;
        entries[stream_number] = (1, output.len() as u32, 0);
        write_stream(
            &mut output,
            stream_number,
            &format!("/Type /ObjStm /N {} /First {first}", group.len()),
            &payload,
        )?;
    }

    let xref_offset = output.len();
    entries[xref_number] = (1, xref_offset as u32, 0);
    let mut next_free = 0;
    for index in (1..entries.len()).rev() {
        if entries[index].0 == 0 {
            entries[index].1 = next_free;
            next_free = index as u32;
        }
    }
    entries[0] = (0, next_free, u16::MAX);
    let size = entries.len();
    let mut xref = ZlibEncoder::new(Vec::new(), Compression::default());
    for (kind, offset, generation) in entries {
        xref.write_all(&[kind])?;
        xref.write_all(&offset.to_be_bytes())?;
        xref.write_all(&generation.to_be_bytes())?;
    }
    let mut fields = b"/Type /XRef /W [1 4 2] ".to_vec();
    write_trailer_fields(&mut fields, request, size)?;
    write_stream(
        &mut output,
        xref_number,
        &String::from_utf8_lossy(&fields),
        &xref.finish()?,
    )?;
    writeln!(output, "startxref\n{xref_offset}\n%%EOF")?;
    Ok(output)
}

fn write_object(output: &mut Vec<u8>, object: &Object) -> io::Result<()> {
    writeln!(output, "{} {} obj", object.number, object.generation)?;
    output.extend_from_slice(object.bytes);
    output.extend_from_slice(b"\nendobj\n\n");
    Ok(())
}

fn write_stream(
    output: &mut Vec<u8>,
    number: usize,
    fields: &str,
    payload: &[u8],
) -> io::Result<()> {
    writeln!(
        output,
        "{number} 0 obj\n<< {fields} /Length {} /Filter /FlateDecode >>\nstream",
        payload.len()
    )?;
    output.extend_from_slice(payload);
    output.extend_from_slice(b"\nendstream\nendobj\n\n");
    Ok(())
}

fn write_trailer_fields(output: &mut Vec<u8>, request: &Request, size: usize) -> io::Result<()> {
    write!(
        output,
        "/Size {size} /Root {} {} R",
        request.root.0, request.root.1
    )?;
    if let Some((number, generation)) = request.info {
        write!(output, " /Info {number} {generation} R")?;
    }
    Ok(())
}
