/**
 * SiftCSV — Premium CSV Parser & Interactive Filter
 * Main Application Logic
 */

document.addEventListener('DOMContentLoaded', () => {
  // ==========================================================================
  // 1. Application State
  // ==========================================================================
  const state = {
    fileName: 'pasted_data.csv',
    rawContent: '',
    delimiter: ',',
    headers: [], // Array of string
    rows: [],    // Array of Array of string (excluding header row)
    filteredIndices: [], // Indices of rows matching search
    viewMode: 'table',  // 'table' | 'list'
    activeTab: 'file',  // 'file' | 'text'
    searchFilters: {
      keyword: '',
      column: 'all',    // 'all' or numeric column index as string
      caseSensitive: false,
      exactMatch: false,
      isRegex: false
    }
  };

  // Sample CSV data for demo purposes
  const SAMPLE_CSV = `ID,Product Name,Category,Price,In Stock,Supplier,Rating
101,AeroGlass Pro Monitor,Electronics,349.99,Yes,AeroTech Systems,4.8
102,VaporStream Mechanical Keyboard,Accessories,129.50,Yes,KeyLabs,4.6
103,Nebula Obsidian Desk Pad,Office,35.00,No,ZenSpace Designs,4.9
104,SiftFit Wireless Earbuds,Electronics,89.99,Yes,AudioLux,4.2
105,Apex Ergonomic Task Chair,Furniture,299.00,Yes,Apex Ergo,4.7
106,Pulse Charge 10K Powerbank,Accessories,45.00,Yes,EnergyGrid,4.5
107,Lumina LED Ambient Bar,Smart Home,64.99,No,LuxLight,4.4
108,CoreLink USB-C Triple Dock,Electronics,159.00,Yes,AeroTech Systems,4.3
109,Zenith Matte Coffee Tumbler,Kitchen,28.00,Yes,ZenSpace Designs,4.8
110,FocusStack Planner 2026,Office,18.50,Yes,PaperForge,4.7`;

  // ==========================================================================
  // 2. DOM Elements Cache
  // ==========================================================================
  const elements = {
    // Tabs
    tabFile: document.getElementById('tab-file'),
    tabText: document.getElementById('tab-text'),
    filePanel: document.getElementById('file-tab-panel'),
    textPanel: document.getElementById('text-tab-panel'),
    
    // Upload controls
    dropZone: document.getElementById('drop-zone'),
    fileInput: document.getElementById('file-input'),
    pasteTextarea: document.getElementById('paste-textarea'),
    btnLoadSample: document.getElementById('btn-load-sample'),
    btnParsePaste: document.getElementById('btn-parse-paste'),
    
    // Stats bar
    statsBar: document.getElementById('stats-bar'),
    statFilename: document.getElementById('stat-filename'),
    statDelimiter: document.getElementById('stat-delimiter'),
    statRows: document.getElementById('stat-rows'),
    statCols: document.getElementById('stat-cols'),
    statMatches: document.getElementById('stat-matches'),
    
    // Filter controls
    filterSection: document.getElementById('filter-section'),
    searchInput: document.getElementById('search-input'),
    btnClearSearch: document.getElementById('btn-clear-search'),
    columnSelect: document.getElementById('column-select'),
    chkCase: document.getElementById('chk-case'),
    chkExact: document.getElementById('chk-exact'),
    chkRegex: document.getElementById('chk-regex'),
    
    // Viewport & Results
    resultsSection: document.getElementById('results-section'),
    resultsViewport: document.getElementById('results-viewport'),
    resultsCountBadge: document.getElementById('results-count-badge'),
    viewModeTable: document.getElementById('view-mode-table'),
    viewModeList: document.getElementById('view-mode-list'),
    tableViewContainer: document.getElementById('table-view-container'),
    listViewContainer: document.getElementById('list-view-container'),
    resultsTable: document.getElementById('results-table'),
    tableHead: document.getElementById('table-head'),
    tableBody: document.getElementById('table-body'),
    cardsGrid: document.getElementById('cards-grid'),
    emptyOverlay: document.getElementById('empty-results-overlay'),
    welcomeHero: document.getElementById('welcome-hero'),
    
    // Action buttons
    btnCopyFiltered: document.getElementById('btn-copy-filtered'),
    btnExportCsv: document.getElementById('btn-export-csv'),
    
    // Feedback Container
    toastContainer: document.getElementById('toast-container')
  };

  // ==========================================================================
  // 3. Delimiter Auto-Detector & Robust State-Machine CSV Parser
  // ==========================================================================
  
  /**
   * Automatically detect the delimiter by analyzing line statistics
   * Supports: comma (,), semicolon (;), tab (\t), pipe (|)
   */
  function detectDelimiter(text) {
    const delimiters = [',', ';', '\t', '|'];
    const lines = text.split(/\r?\n/).slice(0, 5).filter(line => line.trim().length > 0);
    
    if (lines.length === 0) return ',';
    
    const delimiterScores = delimiters.map(delim => {
      // For each delimiter, count how many occurrences are in each sample line
      const counts = lines.map(line => {
        // Count matches, ignore matches inside quotes to avoid noise (approximate)
        let count = 0;
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          if (line[i] === '"') inQuotes = !inQuotes;
          else if (line[i] === delim && !inQuotes) count++;
        }
        return count;
      });
      
      // Calculate average and standard deviation (we want consistent count across rows)
      const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
      if (avg === 0) return { delim, score: 0 };
      
      const variance = counts.reduce((a, b) => a + Math.pow(b - avg, 2), 0) / counts.length;
      const stdDev = Math.sqrt(variance);
      
      // Scoring formula: high average occurrences with high consistency (low standard deviation)
      const score = avg / (stdDev + 1);
      return { delim, score };
    });
    
    // Sort by descending score
    delimiterScores.sort((a, b) => b.score - a.score);
    
    // Return highest scoring delimiter, fallback to comma if no strong signals
    return delimiterScores[0].score > 0 ? delimiterScores[0].delim : ',';
  }

  /**
   * Robust CSV parsing state-machine that respects RFC-4180
   * Correctly handles quotes, commas inside quotes, double quotes, and internal line breaks
   */
  function parseCSV(text, delimiter = ',') {
    const rows = [];
    let currentRow = [];
    let currentCell = '';
    let inQuotes = false;
    let i = 0;
    
    const len = text.length;
    
    while (i < len) {
      const char = text[i];
      const nextChar = text[i + 1];
      
      if (inQuotes) {
        if (char === '"') {
          if (nextChar === '"') {
            // Escaped double quote inside a quote cell ("" -> ")
            currentCell += '"';
            i += 2;
            continue;
          } else {
            // Ending double quote
            inQuotes = false;
            i++;
            continue;
          }
        }
        // Keep everything else inside quotes literally (including commas and newlines)
        currentCell += char;
        i++;
      } else {
        if (char === '"') {
          // Starting double quote
          inQuotes = true;
          i++;
        } else if (char === delimiter) {
          // Cell break
          currentRow.push(currentCell.trim());
          currentCell = '';
          i++;
        } else if (char === '\r' || char === '\n') {
          // Row break
          currentRow.push(currentCell.trim());
          rows.push(currentRow);
          currentRow = [];
          currentCell = '';
          
          // Handle CRLF newlines correctly
          if (char === '\r' && nextChar === '\n') {
            i += 2;
          } else {
            i++;
          }
        } else {
          // Regular character outside quotes
          currentCell += char;
          i++;
        }
      }
    }
    
    // Handle outstanding cells and rows (e.g. if file doesn't end with a newline)
    if (currentCell !== '' || currentRow.length > 0) {
      currentRow.push(currentCell.trim());
      rows.push(currentRow);
    }
    
    // Clean up empty lines at the very end
    return rows.filter(row => row.length > 1 || (row.length === 1 && row[0] !== ''));
  }

  // ==========================================================================
  // 4. Filtering Core Engine
  // ==========================================================================
  
  /**
   * Scans rows based on state search filters and updates filteredIndices
   */
  function filterRows() {
    const { keyword, column, caseSensitive, exactMatch, isRegex } = state.searchFilters;
    const cleanKeyword = caseSensitive ? keyword : keyword.toLowerCase();
    
    if (!keyword) {
      // Empty query matches all rows
      state.filteredIndices = state.rows.map((_, idx) => idx);
      updateFilteredStats();
      renderFilteredResults();
      return;
    }
    
    let regexPattern = null;
    if (isRegex) {
      try {
        regexPattern = new RegExp(keyword, caseSensitive ? '' : 'i');
      } catch (e) {
        // Invalid regex, don't execute search yet. Show subtle warning on state
        state.filteredIndices = [];
        updateFilteredStats();
        renderFilteredResults();
        return;
      }
    }
    
    const results = [];
    const numCols = state.headers.length;
    
    for (let r = 0; r < state.rows.length; r++) {
      const row = state.rows[r];
      let matches = false;
      
      // Determine columns to search
      const searchCols = [];
      if (column === 'all') {
        for (let c = 0; c < numCols; c++) searchCols.push(c);
      } else {
        const colIdx = parseInt(column, 10);
        if (!isNaN(colIdx) && colIdx >= 0 && colIdx < numCols) {
          searchCols.push(colIdx);
        }
      }
      
      // Evaluate matching cells
      for (const colIdx of searchCols) {
        const cellValue = row[colIdx] || '';
        const cleanCell = caseSensitive ? cellValue : cellValue.toLowerCase();
        
        if (isRegex && regexPattern) {
          if (regexPattern.test(cellValue)) {
            matches = true;
            break;
          }
        } else if (exactMatch) {
          if (cleanCell === cleanKeyword) {
            matches = true;
            break;
          }
        } else {
          // Standard substring search
          if (cleanCell.includes(cleanKeyword)) {
            matches = true;
            break;
          }
        }
      }
      
      if (matches) {
        results.push(r);
      }
    }
    
    state.filteredIndices = results;
    updateFilteredStats();
    renderFilteredResults();
  }

  // ==========================================================================
  // 5. Render Pipelines (Table & Card/List Views)
  // ==========================================================================
  
  /**
   * Injects highlighted keyword markup inside cell text safely
   */
  function highlightMatches(text, filters) {
    if (!text) return '';
    const { keyword, caseSensitive, exactMatch, isRegex } = filters;
    if (!keyword) return escapeHTML(text);
    
    let regex;
    if (isRegex) {
      try {
        regex = new RegExp(`(${keyword})`, caseSensitive ? 'g' : 'gi');
      } catch (e) {
        return escapeHTML(text);
      }
    } else if (exactMatch) {
      // Must match cell precisely
      const matches = caseSensitive ? text === keyword : text.toLowerCase() === keyword.toLowerCase();
      return matches 
        ? `<mark class="keyword-match">${escapeHTML(text)}</mark>` 
        : escapeHTML(text);
    } else {
      // Standard substring highlighting, escape keyword characters for regex use safely
      const escapedKeyword = keyword.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
      regex = new RegExp(`(${escapedKeyword})`, caseSensitive ? 'g' : 'gi');
    }
    
    // Safely parse parts of text so we don't inject arbitrary HTML from text content
    const escapedText = escapeHTML(text);
    return escapedText.replace(regex, '<mark class="keyword-match">$1</mark>');
  }

  function escapeHTML(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  /**
   * High performance render pipeline utilizing DocumentFragment
   */
  function renderFilteredResults() {
    const totalMatches = state.filteredIndices.length;
    
    // Handle Empty State
    if (totalMatches === 0) {
      elements.emptyOverlay.hidden = false;
      elements.tableViewContainer.hidden = true;
      elements.listViewContainer.hidden = true;
      elements.btnCopyFiltered.disabled = true;
      elements.btnExportCsv.disabled = true;
      return;
    }
    
    elements.emptyOverlay.hidden = true;
    elements.btnCopyFiltered.disabled = false;
    elements.btnExportCsv.disabled = false;
    
    // 1. Render Table View Mode
    if (state.viewMode === 'table') {
      elements.tableViewContainer.hidden = false;
      elements.listViewContainer.hidden = true;
      
      // Render Headers
      const headFrag = document.createDocumentFragment();
      const trHead = document.createElement('tr');
      
      // Index header row
      const thIdx = document.createElement('th');
      thIdx.textContent = '#';
      thIdx.style.width = '50px';
      trHead.appendChild(thIdx);
      
      state.headers.forEach(h => {
        const th = document.createElement('th');
        th.textContent = h;
        trHead.appendChild(th);
      });
      headFrag.appendChild(trHead);
      
      elements.tableHead.replaceChildren();
      elements.tableHead.appendChild(headFrag);
      
      // Render Rows (capped dynamically for huge files if needed, standard fits nicely)
      const bodyFrag = document.createDocumentFragment();
      const renderLimit = Math.min(totalMatches, 800); // UI cap for smooth DOM rendering performance
      
      for (let i = 0; i < renderLimit; i++) {
        const rowIdx = state.filteredIndices[i];
        const rowData = state.rows[rowIdx];
        
        const tr = document.createElement('tr');
        tr.dataset.rowIdx = rowIdx;
        
        // Row index badge
        const tdIdx = document.createElement('td');
        tdIdx.innerHTML = `<span style="font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-dimmed);">${rowIdx + 1}</span>`;
        tdIdx.style.cursor = 'default';
        tr.appendChild(tdIdx);
        
        rowData.forEach((cell, colIdx) => {
          const td = document.createElement('td');
          // Highlight matches based on current search filter
          td.innerHTML = highlightMatches(cell, state.searchFilters);
          td.title = `Double click to copy: ${cell}`;
          td.dataset.cellVal = cell;
          
          // Hover actions / double click copy
          td.addEventListener('dblclick', (e) => {
            copyTextToClipboard(cell);
            showToast('Copied cell value to clipboard', 'success');
          });
          
          tr.appendChild(td);
        });
        bodyFrag.appendChild(tr);
      }
      
      elements.tableBody.replaceChildren();
      elements.tableBody.appendChild(bodyFrag);
    } 
    
    // 2. Render List View Mode
    else {
      elements.tableViewContainer.hidden = true;
      elements.listViewContainer.hidden = false;
      
      const cardsFrag = document.createDocumentFragment();
      const renderLimit = Math.min(totalMatches, 200); // Stricter list limit for visual neatness
      
      for (let i = 0; i < renderLimit; i++) {
        const rowIdx = state.filteredIndices[i];
        const rowData = state.rows[rowIdx];
        
        const card = document.createElement('div');
        card.className = 'result-card';
        card.dataset.rowIdx = rowIdx;
        
        // Card Title / Row Index
        const cardHeader = document.createElement('div');
        cardHeader.className = 'card-header-idx';
        cardHeader.textContent = `Record #${rowIdx + 1}`;
        card.appendChild(cardHeader);
        
        // Fields representation
        rowData.forEach((cell, colIdx) => {
          const fieldName = state.headers[colIdx] || `Column ${colIdx + 1}`;
          
          const fieldDiv = document.createElement('div');
          fieldDiv.className = 'card-field';
          
          const label = document.createElement('span');
          label.className = 'field-label';
          label.textContent = fieldName;
          
          const val = document.createElement('span');
          val.className = 'field-value';
          val.innerHTML = highlightMatches(cell, state.searchFilters);
          val.title = "Double click to copy";
          
          val.addEventListener('dblclick', () => {
            copyTextToClipboard(cell);
            showToast(`Copied: ${cell}`, 'success');
          });
          
          fieldDiv.appendChild(label);
          fieldDiv.appendChild(val);
          card.appendChild(fieldDiv);
        });
        
        cardsFrag.appendChild(card);
      }
      
      elements.cardsGrid.replaceChildren();
      elements.cardsGrid.appendChild(cardsFrag);
    }
  }

  // ==========================================================================
  // 6. Action Handlers (Clipboard, Downloads, Sample Injector)
  // ==========================================================================
  
  /**
   * Format standard CSV text strings complying to CSV spec
   */
  function formatCSVString(value) {
    if (value === null || value === undefined) return '';
    const text = String(value);
    
    // Check if cell contains quotes, delimiters, or line breaks requiring enclosing
    if (text.includes('"') || text.includes(',') || text.includes(';') || text.includes('\n') || text.includes('\r')) {
      return `"${text.replace(/"/g, '""')}"`;
    }
    return text;
  }

  /**
   * Regenerates a formatted CSV text of ONLY filtered matches
   */
  function getFilteredCSVContent() {
    const delim = state.delimiter;
    const headerRow = state.headers.map(formatCSVString).join(delim);
    const contentRows = state.filteredIndices.map(idx => {
      return state.rows[idx].map(formatCSVString).join(delim);
    });
    return [headerRow, ...contentRows].join('\n');
  }

  /**
   * Copies raw filtered table entries as standard CSV to clipboard
   */
  elements.btnCopyFiltered.addEventListener('click', () => {
    if (state.filteredIndices.length === 0) return;
    const csvContent = getFilteredCSVContent();
    
    copyTextToClipboard(csvContent)
      .then(() => {
        showToast(`Copied ${state.filteredIndices.length} filtered rows as CSV!`, 'success');
      })
      .catch(() => {
        showToast('Failed to copy to clipboard', 'error');
      });
  });

  /**
   * Triggers client-side browser file download of filtered rows
   */
  elements.btnExportCsv.addEventListener('click', () => {
    if (state.filteredIndices.length === 0) return;
    const csvContent = getFilteredCSVContent();
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    
    // Compose clean output file name, e.g. filtered_myfile.csv
    const originalBase = state.fileName.replace(/\.[^/.]+$/, "");
    link.setAttribute('href', url);
    link.setAttribute('download', `filtered_${originalBase}.csv`);
    link.style.visibility = 'hidden';
    
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    showToast('Downloaded filtered CSV file successfully!', 'success');
  });

  /**
   * Injects sample mock data instantly for immediate trial
   */
  elements.btnLoadSample.addEventListener('click', () => {
    elements.pasteTextarea.value = SAMPLE_CSV;
    state.fileName = 'sample_demo_records.csv';
    showToast('Sample spreadsheet loaded! Press "Parse Paste Data" below to load.', 'info');
  });

  elements.btnParsePaste.addEventListener('click', () => {
    const rawVal = elements.pasteTextarea.value.trim();
    if (!rawVal) {
      showToast('Please paste raw CSV data first!', 'error');
      return;
    }
    
    state.fileName = 'pasted_data.csv';
    processRawText(rawVal);
  });

  // ==========================================================================
  // 7. Parsing Pipeline & Metadata Setup
  // ==========================================================================
  
  function processRawText(text) {
    if (!text) return;
    
    state.rawContent = text;
    // Delimiter auto-detector
    state.delimiter = detectDelimiter(text);
    
    // Parse
    const parsedData = parseCSV(text, state.delimiter);
    if (parsedData.length < 1) {
      showToast('Invalid CSV format. Could not parse data lines.', 'error');
      return;
    }
    
    // Segment header vs content rows
    state.headers = parsedData[0];
    state.rows = parsedData.slice(1);
    state.filteredIndices = state.rows.map((_, idx) => idx);
    
    // Populate dynamic drop-downs & statistics
    setupFilterColumns();
    updateMetadataDisplay();
    
    // Clear previous search keyword inputs
    elements.searchInput.value = '';
    state.searchFilters.keyword = '';
    elements.btnClearSearch.hidden = true;
    
    // Toggle UI displays
    elements.welcomeHero.hidden = true;
    elements.statsBar.hidden = false;
    elements.filterSection.hidden = false;
    elements.resultsSection.hidden = false;
    
    // Perform initial draw
    renderFilteredResults();
    
    showToast(`Successfully parsed CSV containing ${state.rows.length} records!`, 'success');
  }

  function setupFilterColumns() {
    // Rebuild Target Column select options
    elements.columnSelect.replaceChildren();
    
    // Default search all columns option
    const optAll = document.createElement('option');
    optAll.value = 'all';
    optAll.textContent = '🔍 Search All Columns';
    elements.columnSelect.appendChild(optAll);
    
    state.headers.forEach((h, idx) => {
      const opt = document.createElement('option');
      opt.value = idx.toString();
      opt.textContent = `🎯 ${h}`;
      elements.columnSelect.appendChild(opt);
    });
  }

  function updateMetadataDisplay() {
    elements.statFilename.textContent = state.fileName;
    
    let delimLabel = 'Comma ( , )';
    if (state.delimiter === ';') delimLabel = 'Semicolon ( ; )';
    else if (state.delimiter === '\t') delimLabel = 'Tab ( \\t )';
    else if (state.delimiter === '|') delimLabel = 'Pipe ( | )';
    
    elements.statDelimiter.textContent = delimLabel;
    elements.statRows.textContent = state.rows.length.toLocaleString();
    elements.statCols.textContent = state.headers.length.toLocaleString();
    elements.statMatches.textContent = state.filteredIndices.length.toLocaleString();
    elements.resultsCountBadge.textContent = `${state.filteredIndices.length.toLocaleString()} rows`;
  }

  function updateFilteredStats() {
    elements.statMatches.textContent = state.filteredIndices.length.toLocaleString();
    elements.resultsCountBadge.textContent = `${state.filteredIndices.length.toLocaleString()} rows`;
  }

  // ==========================================================================
  // 8. Event Listeners & UI Binding Controls
  // ==========================================================================
  
  // Real-time Search Input listener with micro debounce
  let searchTimeout = null;
  elements.searchInput.addEventListener('input', (e) => {
    const val = e.target.value;
    state.searchFilters.keyword = val;
    elements.btnClearSearch.hidden = val.length === 0;
    
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      filterRows();
    }, 120); // Responsive filtering latency
  });

  elements.btnClearSearch.addEventListener('click', () => {
    elements.searchInput.value = '';
    state.searchFilters.keyword = '';
    elements.btnClearSearch.hidden = true;
    filterRows();
    elements.searchInput.focus();
  });

  // Controls bindings
  elements.columnSelect.addEventListener('change', (e) => {
    state.searchFilters.column = e.target.value;
    filterRows();
  });

  elements.chkCase.addEventListener('change', (e) => {
    state.searchFilters.caseSensitive = e.target.checked;
    filterRows();
  });

  elements.chkExact.addEventListener('change', (e) => {
    state.searchFilters.exactMatch = e.target.checked;
    // Disable incompatible options
    if (e.target.checked) {
      elements.chkRegex.checked = false;
      state.searchFilters.isRegex = false;
    }
    filterRows();
  });

  elements.chkRegex.addEventListener('change', (e) => {
    state.searchFilters.isRegex = e.target.checked;
    // Disable incompatible options
    if (e.target.checked) {
      elements.chkExact.checked = false;
      state.searchFilters.exactMatch = false;
    }
    filterRows();
  });

  // View Mode switches
  elements.viewModeTable.addEventListener('click', () => {
    if (state.viewMode === 'table') return;
    state.viewMode = 'table';
    elements.viewModeTable.classList.add('active');
    elements.viewModeList.classList.remove('active');
    renderFilteredResults();
  });

  elements.viewModeList.addEventListener('click', () => {
    if (state.viewMode === 'list') return;
    state.viewMode = 'list';
    elements.viewModeList.classList.add('active');
    elements.viewModeTable.classList.remove('active');
    renderFilteredResults();
  });

  // Tab management (Drag File vs Paste Input)
  elements.tabFile.addEventListener('click', () => {
    setActiveTab('file');
  });

  elements.tabText.addEventListener('click', () => {
    setActiveTab('text');
  });

  function setActiveTab(tab) {
    if (state.activeTab === tab) return;
    state.activeTab = tab;
    
    if (tab === 'file') {
      elements.tabFile.classList.add('active');
      elements.tabFile.setAttribute('aria-selected', 'true');
      elements.tabText.classList.remove('active');
      elements.tabText.setAttribute('aria-selected', 'false');
      
      elements.filePanel.classList.add('active');
      elements.filePanel.hidden = false;
      elements.textPanel.classList.remove('active');
      elements.textPanel.hidden = true;
    } else {
      elements.tabText.classList.add('active');
      elements.tabText.setAttribute('aria-selected', 'true');
      elements.tabFile.classList.remove('active');
      elements.tabFile.setAttribute('aria-selected', 'false');
      
      elements.textPanel.classList.add('active');
      elements.textPanel.hidden = false;
      elements.filePanel.classList.remove('active');
      elements.filePanel.hidden = true;
    }
  }

  // ==========================================================================
  // 9. Upload Drag-and-Drop Binding Hooks
  // ==========================================================================
  
  elements.fileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) handleSelectedFile(file);
  });

  // Drag over visual toggle indicators
  ['dragenter', 'dragover'].forEach(eventName => {
    elements.dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      elements.dropZone.classList.add('drag-over');
    }, false);
  });

  ['dragleave', 'drop'].forEach(eventName => {
    elements.dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      elements.dropZone.classList.remove('drag-over');
    }, false);
  });

  elements.dropZone.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    const file = dt.files[0];
    if (file) handleSelectedFile(file);
  });

  function handleSelectedFile(file) {
    // Verify file size limit (50MB)
    const limit = 50 * 1024 * 1024;
    if (file.size > limit) {
      showToast('File size exceeds the 50MB benchmark limit.', 'error');
      return;
    }
    
    state.fileName = file.name;
    
    const reader = new FileReader();
    reader.onload = (event) => {
      const rawText = event.target.result;
      processRawText(rawText);
    };
    reader.onerror = () => {
      showToast('Error occurred while reading the file.', 'error');
    };
    
    reader.readAsText(file);
  }

  // ==========================================================================
  // 10. Toast Feedback & Copy Helpers
  // ==========================================================================
  
  function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    
    // Fallback approach
    return new Promise((resolve, reject) => {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed'; // Avoid scrolling scrollports
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      
      try {
        const successful = document.execCommand('copy');
        document.body.removeChild(textarea);
        if (successful) resolve();
        else reject();
      } catch (err) {
        document.body.removeChild(textarea);
        reject(err);
      }
    });
  }

  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    // Embed inline custom feedback SVGs
    let svgIcon = '';
    if (type === 'success') {
      svgIcon = `<svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
    } else if (type === 'error') {
      svgIcon = `<svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`;
    } else {
      svgIcon = `<svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;
    }
    
    toast.innerHTML = `
      ${svgIcon}
      <span>${message}</span>
    `;
    
    elements.toastContainer.appendChild(toast);
    
    // Auto erase toast after expiration
    setTimeout(() => {
      toast.classList.add('fade-out');
      toast.addEventListener('animationend', () => {
        toast.remove();
      });
    }, 3800);
  }
});
