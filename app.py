import os
import re
import time
import xml.etree.ElementTree as ET
import urllib.request
from flask import Flask, jsonify, render_template, request

app = Flask(__name__)

# Cache configuration
FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"
CACHE_DURATION = 300  # Cache feed for 5 minutes
cache_data = {
    "entries": None,
    "last_updated": 0
}

def clean_html_to_text(html):
    """Strips HTML tags and unescapes basic HTML entities for clean plain text."""
    # Remove code block formatting or styling if any
    text = re.sub(r'<[^>]+>', ' ', html)
    # Unescape common HTML entities
    text = (text.replace('&amp;', '&')
                .replace('&lt;', '<')
                .replace('&gt;', '>')
                .replace('&quot;', '"')
                .replace('&#39;', "'")
                .replace('&nbsp;', ' '))
    # Normalize whitespaces
    text = ' '.join(text.split())
    return text

def parse_xml_feed(xml_content):
    """Parses Atom XML feed and splits compound entries into individual updates."""
    # Define namespace for Atom feed
    ns = {'atom': 'http://www.w3.org/2005/Atom'}
    
    try:
        root = ET.fromstring(xml_content)
    except ET.ParseError as e:
        print(f"XML parse error: {e}")
        return []

    parsed_updates = []
    
    # Iterate through each entry in the feed
    for entry_el in root.findall('atom:entry', ns):
        title_el = entry_el.find('atom:title', ns)
        updated_el = entry_el.find('atom:updated', ns)
        id_el = entry_el.find('atom:id', ns)
        content_el = entry_el.find('atom:content', ns)
        
        # Link extraction
        link_href = ""
        for link_el in entry_el.findall('atom:link', ns):
            if link_el.attrib.get('rel') == 'alternate' or not link_href:
                link_href = link_el.attrib.get('href', '')

        entry_title = title_el.text.strip() if title_el is not None else "Unknown Date"
        entry_updated = updated_el.text.strip() if updated_el is not None else ""
        entry_id = id_el.text.strip() if id_el is not None else ""
        raw_html = content_el.text if content_el is not None else ""

        if not raw_html:
            continue

        # Split entry content by <h3> tags
        # E.g. <h3>Feature</h3> <p>...</p> <h3>Issue</h3> <p>...</p>
        h3_pattern = re.compile(r'<h3>(.*?)</h3>', re.IGNORECASE | re.DOTALL)
        types = h3_pattern.findall(raw_html)
        chunks = h3_pattern.split(raw_html)

        # If there are no h3 tags, chunks will be [raw_html]
        if len(chunks) <= 1:
            content_clean = raw_html.strip()
            text_clean = clean_html_to_text(content_clean)
            parsed_updates.append({
                "id": f"{entry_id}_0",
                "entry_id": entry_id,
                "date": entry_title,
                "updated": entry_updated,
                "link": link_href,
                "type": "Update",
                "content_html": content_clean,
                "content_text": text_clean
            })
        else:
            # chunks splits as: [before_first, type1, content1, type2, content2, ...]
            # So range starts from 1, step by 2
            sub_idx = 0
            for i in range(1, len(chunks), 2):
                update_type = chunks[i].strip()
                update_content = chunks[i+1].strip() if i+1 < len(chunks) else ""
                
                if not update_content:
                    continue
                
                text_clean = clean_html_to_text(update_content)
                parsed_updates.append({
                    "id": f"{entry_id}_{sub_idx}",
                    "entry_id": entry_id,
                    "date": entry_title,
                    "updated": entry_updated,
                    "link": link_href,
                    "type": update_type,
                    "content_html": update_content,
                    "content_text": text_clean
                })
                sub_idx += 1
                
    return parsed_updates

def fetch_and_parse_feed(force_refresh=False):
    """Fetches the RSS feed from source or returns the cached data if fresh."""
    global cache_data
    current_time = time.time()
    
    # Return cached data if available and not expired (and refresh not forced)
    if not force_refresh and cache_data["entries"] is not None:
        if current_time - cache_data["last_updated"] < CACHE_DURATION:
            return cache_data["entries"]

    try:
        # User-agent header to mimic browser requests if GCP blocks generic Python UA
        req = urllib.request.Request(
            FEED_URL, 
            headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'}
        )
        with urllib.request.urlopen(req, timeout=15) as response:
            xml_data = response.read().decode('utf-8')
            
        entries = parse_xml_feed(xml_data)
        
        # Save to cache
        cache_data["entries"] = entries
        cache_data["last_updated"] = current_time
        return entries
        
    except Exception as e:
        print(f"Error fetching feed: {e}")
        # If fetch fails, return cached data as fallback, even if expired
        if cache_data["entries"] is not None:
            return cache_data["entries"]
        # If cache is also empty, raise error or return empty list
        return []

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/releases')
def get_releases():
    force_refresh = request.args.get('refresh', 'false').lower() == 'true'
    try:
        updates = fetch_and_parse_feed(force_refresh=force_refresh)
        return jsonify({
            "status": "success",
            "count": len(updates),
            "updated_at": cache_data["last_updated"],
            "data": updates
        })
    except Exception as e:
        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500

if __name__ == '__main__':
    # Run the server on port 5000
    app.run(host='127.0.0.1', port=5000, debug=True)
