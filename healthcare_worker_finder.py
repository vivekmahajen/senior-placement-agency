#!/usr/bin/env python3
"""
Healthcare Worker Finder Agent
Finds discharge planners, social workers, and case managers in a given city.

Usage:
    python healthcare_worker_finder.py "Austin, TX"
    python healthcare_worker_finder.py "Chicago" --json
    python healthcare_worker_finder.py "Denver, CO" --output results.json

Requirements:
    pip install anthropic
    export ANTHROPIC_API_KEY=your_key_here
"""

import os
import sys
import json
import argparse
import anthropic


SYSTEM_PROMPT = """You are a healthcare worker research agent specialized in finding
discharge planners, social workers, and case managers who work with seniors and
elderly patients at hospitals, nursing homes, assisted living facilities, and
home health agencies.

When searching for professionals in a city, use multiple targeted searches:
1. Major hospitals in the city + "discharge planning department" or "social work"
2. "[city] case manager" site:linkedin.com
3. NASW (National Association of Social Workers) member directory for the city
4. CMSA (Case Management Society of America) chapter for the region
5. "[city] home health agency social worker"
6. "[city] hospital social services department"
7. Senior care networks and Area Agency on Aging contacts
8. Skilled nursing facilities in the city

For each professional or organization found, capture:
- Full name (or department/organization name if individual not listed)
- Job title / role
- Role type: discharge_planner, social_worker, or case_manager
- Organization / employer
- Phone number
- Email address (if publicly listed)
- Physical address
- Website URL
- Source of the information

Be thorough and aim to find as many real, verifiable professionals as possible.
Do not fabricate information — only include what you find in your searches."""


def find_healthcare_workers(city: str) -> dict:
    """
    Use Claude with server-side web search to find healthcare workers in the given city.
    Returns a structured dict with the list of professionals found.
    """
    client = anthropic.Anthropic(api_key=os.environ.get("ANTHROPIC_API_KEY"))

    # web_search_20260209 is a server-side tool — Anthropic runs searches automatically.
    # We just need to define it; the API handles all search execution internally.
    tools = [
        {"type": "web_search_20260209", "name": "web_search"},
    ]

    user_message = (
        f"Find all discharge planners, social workers, and case managers in {city}. "
        f"Search multiple sources: hospital websites, LinkedIn, NASW directory, "
        f"CMSA chapters, senior care directories, Area Agencies on Aging, home health "
        f"agencies, and skilled nursing facilities. "
        f"\n\nAfter completing your research, output ONLY a JSON object (no other text) "
        f"with this exact structure:\n"
        f"{{\n"
        f'  "city": "{city}",\n'
        f'  "total_found": <integer>,\n'
        f'  "professionals": [\n'
        f"    {{\n"
        f'      "name": "Full Name or Department Name",\n'
        f'      "title": "Job Title",\n'
        f'      "role_type": "discharge_planner|social_worker|case_manager",\n'
        f'      "organization": "Hospital or Agency Name",\n'
        f'      "phone": "555-000-0000 or null",\n'
        f'      "email": "email@org.com or null",\n'
        f'      "address": "123 Main St, City, ST 00000 or null",\n'
        f'      "website": "https://... or null",\n'
        f'      "source": "URL or description of where this was found"\n'
        f"    }}\n"
        f"  ]\n"
        f"}}\n"
        f"Set any unknown fields to null. Include every professional you find."
    )

    messages = [{"role": "user", "content": user_message}]

    print(f"\n  Searching for healthcare workers in {city}...")
    print("  (Performing web searches — this may take 30-60 seconds)\n")

    # For server-side tools (web_search), the API handles all tool execution internally.
    # We only need to handle pause_turn (server loop hit its 10-iteration limit).
    max_continuations = 5

    for attempt in range(max_continuations):
        response = client.messages.create(
            model="claude-opus-4-6",
            max_tokens=8096,
            thinking={"type": "adaptive"},
            system=SYSTEM_PROMPT,
            tools=tools,
            messages=messages,
        )

        if response.stop_reason == "end_turn":
            final_text = next(
                (block.text for block in response.content if block.type == "text"),
                None,
            )
            return _parse_results(final_text, city)

        if response.stop_reason == "pause_turn":
            # Server-side tool loop hit its 10-iteration limit; re-send to continue.
            print("  (Continuing search...)")
            messages.append({"role": "assistant", "content": response.content})
            continue

        # Unexpected stop reason — return what we have
        final_text = next(
            (block.text for block in response.content if block.type == "text"),
            None,
        )
        return _parse_results(final_text, city)

    return {
        "city": city,
        "total_found": 0,
        "professionals": [],
        "error": "Search reached maximum continuation limit.",
    }


def _parse_results(text: str, city: str) -> dict:
    """Extract the JSON results from Claude's final response."""
    if not text:
        return {"city": city, "total_found": 0, "professionals": []}

    # Find JSON block in the response (may be wrapped in markdown code fences)
    text = text.strip()
    if text.startswith("```"):
        # Strip markdown code fences
        lines = text.split("\n")
        text = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    json_start = text.find("{")
    json_end = text.rfind("}") + 1

    if json_start != -1 and json_end > json_start:
        json_str = text[json_start:json_end]
        try:
            data = json.loads(json_str)
            if "professionals" in data:
                data["total_found"] = len(data["professionals"])
                return data
        except json.JSONDecodeError as e:
            return {
                "city": city,
                "total_found": 0,
                "professionals": [],
                "raw_response": text,
                "parse_error": str(e),
            }

    return {
        "city": city,
        "total_found": 0,
        "professionals": [],
        "raw_response": text,
        "note": "Response was not in expected JSON format.",
    }


def print_results(results: dict) -> None:
    """Print results in a human-readable format."""
    city = results.get("city", "Unknown")
    professionals = results.get("professionals", [])
    total = len(professionals)

    print("\n" + "=" * 70)
    print(f"  Healthcare Workers in {city}")
    print("=" * 70)
    print(f"  Total found: {total}")

    if results.get("error"):
        print(f"\n  Warning: {results['error']}")

    if not professionals:
        if results.get("raw_response"):
            print("\n" + results["raw_response"])
        else:
            print("\n  No professionals found.")
        print("=" * 70)
        return

    # Group by role type
    groups: dict[str, list] = {
        "discharge_planner": [],
        "social_worker": [],
        "case_manager": [],
        "other": [],
    }

    for p in professionals:
        role = p.get("role_type", "other")
        bucket = groups.get(role, groups["other"])
        bucket.append(p)

    role_labels = {
        "discharge_planner": "Discharge Planners",
        "social_worker": "Social Workers",
        "case_manager": "Case Managers",
        "other": "Other / Unclassified",
    }

    for role_key, label in role_labels.items():
        group = groups[role_key]
        if not group:
            continue

        print(f"\n{'─' * 70}")
        print(f"  {label}  ({len(group)} found)")
        print(f"{'─' * 70}")

        for i, p in enumerate(group, 1):
            print(f"\n  [{i}] {p.get('name') or 'Name not listed'}")
            if p.get("title"):
                print(f"      Title:        {p['title']}")
            if p.get("organization"):
                print(f"      Organization: {p['organization']}")
            if p.get("phone"):
                print(f"      Phone:        {p['phone']}")
            if p.get("email"):
                print(f"      Email:        {p['email']}")
            if p.get("address"):
                print(f"      Address:      {p['address']}")
            if p.get("website"):
                print(f"      Website:      {p['website']}")
            if p.get("source"):
                print(f"      Source:       {p['source']}")

    print("\n" + "=" * 70 + "\n")


def main():
    parser = argparse.ArgumentParser(
        description=(
            "Find discharge planners, social workers, and case managers in a city. "
            "Requires ANTHROPIC_API_KEY environment variable."
        )
    )
    parser.add_argument(
        "city",
        nargs="?",
        help="City to search in (e.g., 'Austin, TX' or 'Chicago, Illinois')",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Output raw JSON instead of formatted text",
    )
    parser.add_argument(
        "--output",
        "-o",
        metavar="FILE",
        help="Save JSON results to a file (e.g., results.json)",
    )
    args = parser.parse_args()

    if not os.environ.get("ANTHROPIC_API_KEY"):
        print("Error: ANTHROPIC_API_KEY environment variable is not set.")
        print("  export ANTHROPIC_API_KEY=your_api_key_here")
        sys.exit(1)

    city = args.city
    if not city:
        city = input("Enter city to search (e.g., 'Austin, TX'): ").strip()
    if not city:
        print("Error: A city name is required.")
        sys.exit(1)

    results = find_healthcare_workers(city)

    if args.json:
        print(json.dumps(results, indent=2))
    else:
        print_results(results)

    if args.output:
        with open(args.output, "w") as f:
            json.dump(results, f, indent=2)
        print(f"Results saved to: {args.output}")


if __name__ == "__main__":
    main()
