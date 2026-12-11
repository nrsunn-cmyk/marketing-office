import { crc32, deflateRawSync } from "node:zlib";

/** 작은 파일 몇 개를 ZIP 하나로 묶는다(크롬 확장 내려받기용). */
export function zip(files: { name: string; data: Buffer }[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const body = deflateRawSync(f.data);
    const h = Buffer.alloc(26); // 두 머리말이 같이 쓰는 부분
    h.writeUInt16LE(20, 0); // 푸는 데 필요한 버전
    h.writeUInt16LE(0x0800, 2); // 이름은 UTF-8
    h.writeUInt16LE(8, 4); // deflate
    h.writeUInt16LE(0x21, 8); // 1980-01-01
    h.writeUInt32LE(crc32(f.data), 10);
    h.writeUInt32LE(body.length, 14);
    h.writeUInt32LE(f.data.length, 18);
    h.writeUInt16LE(name.length, 22);
    const start = Buffer.alloc(4);
    start.writeUInt32LE(offset);
    parts.push(Buffer.from("PK\x03\x04", "latin1"), h, name, body);
    central.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), h, Buffer.alloc(10), start, name);
    offset += 4 + h.length + name.length + body.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}
