import os
import sys
import xml.etree.ElementTree as ET
from pathlib import Path


report_path = Path(os.environ.get("TEST_REPORT_XML", "build/test-results/test/results.xml"))
if not report_path.exists():
    message = f"Test report was not created: `{report_path}`"
    print(message)
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_path:
        Path(summary_path).open("a", encoding="utf-8").write(f"### Lint and Test summary\n\n{message}\n")
    sys.exit(0)


root = ET.parse(report_path).getroot()
cases = list(root.iter("testcase"))
failures = [case for case in cases if case.find("failure") is not None or case.find("error") is not None]
skipped = [case for case in cases if case.find("skipped") is not None]
passed = len(cases) - len(failures) - len(skipped)
duration = sum(float(case.attrib.get("time", "0")) for case in cases)
status = "SUCCESS" if passed and not failures else "FAILURE"

lines = [
    "### Lint and Test summary",
    "",
    "| 결과 | 전체 | 통과 | 실패 | 건너뜀 | 테스트 시간 |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    f"| `{status}` | {len(cases)} | {passed} | {len(failures)} | {len(skipped)} | {duration:.3f}s |",
]

report_url = os.environ.get("REPORT_URL", "")
if report_url:
    lines.extend(["", f"[HTML 리포트 받기]({report_url})"])

if failures:
    lines.extend(["", "| 클래스 | 테스트 | 실패 메시지 |", "| --- | --- | --- |"])
    for case in failures:
        failure = case.find("failure")
        if failure is None:
            failure = case.find("error")
        message = (failure.attrib.get("message", "") if failure is not None else "").strip()
        if not message and failure is not None:
            message = (failure.text or "").strip().partition("\n")[0]
        escaped_message = message.replace("`", "\\`")
        lines.append(
            f"| `{case.attrib.get('classname', '')}` | `{case.attrib.get('name', '')}` | `{escaped_message}` |"
        )

output = "\n".join(lines) + "\n"
print(output, end="")
summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
if summary_path:
    with Path(summary_path).open("a", encoding="utf-8") as summary:
        summary.write(output)
