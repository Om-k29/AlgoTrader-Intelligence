import re
from pathlib import Path

import chromadb
from chromadb import Documents, EmbeddingFunction, Embeddings
from sentence_transformers import SentenceTransformer

DOCS_DIR = Path(__file__).parent / "knowledge_base_docs"
CHROMA_DIR = Path(__file__).parent / "chroma_store"

CHUNK_SIZE_WORDS = 120
CHUNK_OVERLAP_WORDS = 20

_model = None


def _get_model():
    global _model
    if _model is None:
        _model = SentenceTransformer("sentence-transformers/all-MiniLM-L6-v2")
    return _model


class HuggingFaceEmbeddingFunction(EmbeddingFunction):
    def __init__(self):
        pass

    def __call__(self, input: Documents) -> Embeddings:
        model = _get_model()
        embeddings = model.encode(list(input), convert_to_numpy=True)
        return embeddings.tolist()


def _chunk_text(text, chunk_size=CHUNK_SIZE_WORDS, overlap=CHUNK_OVERLAP_WORDS):
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    chunks = []
    for para in paragraphs:
        words = para.split()
        if len(words) <= chunk_size:
            chunks.append(para)
        else:
            start = 0
            while start < len(words):
                chunk = " ".join(words[start:start + chunk_size])
                chunks.append(chunk)
                start += chunk_size - overlap
    return chunks


def build_index():
    client = chromadb.PersistentClient(path=str(CHROMA_DIR))
    embed_fn = HuggingFaceEmbeddingFunction()
    try:
        client.delete_collection("trading_knowledge")
    except Exception:
        pass
    collection = client.create_collection("trading_knowledge", embedding_function=embed_fn)

    ids, documents, metadatas = [], [], []
    for doc_path in sorted(DOCS_DIR.glob("*.txt")):
        text = doc_path.read_text()
        for i, chunk in enumerate(_chunk_text(text)):
            ids.append(f"{doc_path.stem}_{i}")
            documents.append(chunk)
            metadatas.append({"source": doc_path.name})

    if documents:
        collection.add(ids=ids, documents=documents, metadatas=metadatas)

    return collection


def get_collection():
    client = chromadb.PersistentClient(path=str(CHROMA_DIR))
    embed_fn = HuggingFaceEmbeddingFunction()
    try:
        return client.get_collection("trading_knowledge", embedding_function=embed_fn)
    except Exception:
        return build_index()


def list_documents() -> list:
    """
    Real, server-side list of every document currently in the knowledge base
    — not client-side session state, so it survives a page refresh. Groups
    chunks by source and returns one entry per document.
    """
    collection = get_collection()
    all_items = collection.get()
    counts = {}
    for meta in all_items["metadatas"]:
        source = meta["source"]
        counts[source] = counts.get(source, 0) + 1
    return [{"source": src, "chunks": n} for src, n in sorted(counts.items())]


def delete_document(source_name: str) -> int:
    """
    Removes every chunk belonging to a document. After this, any concept
    that was only grounded by this document will correctly fail retrieval
    again — generate_strategy_code() will refuse it, exactly as if it had
    never been uploaded.
    """
    collection = get_collection()
    existing = collection.get(where={"source": source_name})
    count = len(existing["ids"])
    if count > 0:
        collection.delete(where={"source": source_name})
    return count


def add_document(file_path: Path, source_name: str = None) -> int:
    """
    Ingests a new .txt or .pdf file into the EXISTING collection (does not
    rebuild — your original knowledge_base_docs entries stay untouched).
    This is the actual missing piece: previously the only way to add
    knowledge was editing .txt files by hand before build_index() ran.
    Returns the number of chunks added.
    """
    source_name = source_name or file_path.name

    if file_path.suffix.lower() == ".pdf":
        from pypdf import PdfReader
        reader = PdfReader(str(file_path))
        text = "\n\n".join(page.extract_text() or "" for page in reader.pages)
    else:
        text = file_path.read_text()

    chunks = _chunk_text(text)
    if not chunks:
        return 0

    collection = get_collection()
    existing = collection.get(where={"source": source_name})
    next_start = len(existing["ids"]) if existing["ids"] else 0

    ids = [f"{Path(source_name).stem}_{next_start + i}" for i in range(len(chunks))]
    metadatas = [{"source": source_name} for _ in chunks]
    collection.add(ids=ids, documents=chunks, metadatas=metadatas)

    return len(chunks)


# How close a retrieved chunk must be to count as "actually relevant" rather
# than just "closest of whatever exists." ChromaDB's default distance here is
# squared L2 (lower = more similar) — this number is a starting point, NOT
# empirically calibrated on real embeddings (no network access to download
# the model from this environment). Run calibrate_threshold.py on your
# machine and adjust this based on the real gap between grounded and
# ungrounded queries you see there.
MAX_RELEVANT_DISTANCE = 1.1


def retrieve_context(query, n_results=3, max_distance=MAX_RELEVANT_DISTANCE):
    """
    Returns only chunks within max_distance — NOT just the top-N regardless
    of relevance. If nothing is close enough, returns an empty list, which
    callers should treat as "no grounding found," not silently proceed.
    """
    collection = get_collection()
    results = collection.query(query_texts=[query], n_results=n_results)
    out = []
    for doc, meta, dist in zip(results["documents"][0], results["metadatas"][0], results["distances"][0]):
        if dist <= max_distance:
            out.append({"text": doc, "source": meta["source"], "distance": round(float(dist), 3)})
    return out

def _test():
    build_index()

    r1 = retrieve_context("what does tight stop loss mean", n_results=2)
    print("Query: 'what does tight stop loss mean'")
    for r in r1:
        print(f"  [{r['source']}] {r['text'][:100]}...")

    r2 = retrieve_context("what is a fair value gap FVG", n_results=2)
    print("\nQuery: 'what is a fair value gap FVG'")
    for r in r2:
        print(f"  [{r['source']}] {r['text'][:100]}...")


if __name__ == "__main__":
    _test()