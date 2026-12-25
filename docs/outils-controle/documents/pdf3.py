import sys
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome'); g=b.new_page(); g.goto('file:///home/claude/audit/x.html')
    g.pdf(path=sys.argv[1],prefer_css_page_size=True,print_background=True,display_header_footer=True,header_template='<span></span>',tagged=True,
      footer_template='<div style="font:8pt Inter;color:#4a5a69;width:100%;padding:0 18mm;display:flex;justify-content:space-between"><span>Elite Job · Rapport d’exécution · Confidentiel</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>')
    b.close()
