import React, { useState, useRef, useEffect } from 'react';
import kohyoungLogo from '../logo/KohyoungLogo.jpg';

// Image extensions sent through "images"; everything else goes to "attachments".
// SVG is intentionally excluded (it can contain scripts) and is treated as a normal attachment.
const IMAGE_EXTENSIONS = new Set([
  'jpg', 'jpeg', 'jfif', 'png', 'gif', 'bmp', 'webp', 'tif', 'tiff', 'ico', 'heic', 'heif', 'avif'
]);

const getFileExtension = (name) => {
  if (typeof name !== 'string') return '';
  const match = name.trim().toLowerCase().match(/\.([a-z0-9]{1,10})$/);
  return match ? match[1] : '';
};

// Classify by file extension first; fall back to MIME type only when the name has no extension
const isImageAttachment = (name, type) => {
  const ext = getFileExtension(name);
  if (ext) return IMAGE_EXTENSIONS.has(ext);
  return typeof type === 'string' && type.startsWith('image/') && type !== 'image/svg+xml';
};

const sanitizePathSegment = (value, maxLength = 150) => {
  if (typeof value !== 'string') return '';
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    decoded = value;
  }
  const cleaned = decoded
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);

  if (cleaned === '__proto__' || cleaned === 'constructor' || cleaned === 'prototype') {
    return '';
  }
  return cleaned;
};

// Extract company and serialNumber from query string first, then fallback to URL path segments
const extractCompanyAndSerialFromLocation = (loc = window.location) => {
  let companyFromQuery = '';
  let serialFromQuery = '';

  try {
    const href = loc.href || '';
    const search = loc.search || '';
    let rawQuery = search.startsWith('?') ? search.slice(1) : '';
    if (!rawQuery && href.includes('?')) {
      rawQuery = (href.split('?')[1] || '').split('#')[0] || '';
    }

    if (rawQuery) {
      const params = new URLSearchParams(rawQuery);
      companyFromQuery = sanitizePathSegment(
        params.get('company') || params.get('customer') || params.get('comp') || '',
        150
      );
      serialFromQuery = sanitizePathSegment(
        params.get('serialNumber') || params.get('serial') || params.get('sn') || '',
        150
      );

      // Support keyless query pairs such as ?Samsung&12345678
      if (!companyFromQuery || !serialFromQuery) {
        const positionalValues = [];
        for (const part of rawQuery.split('&').filter(Boolean)) {
          if (!part.includes('=')) {
            const cleaned = sanitizePathSegment(part.replace(/\+/g, ' '), 150);
            if (cleaned) positionalValues.push(cleaned);
          }
        }
        if (!companyFromQuery && positionalValues[0]) {
          companyFromQuery = positionalValues[0];
        }
        if (!serialFromQuery && positionalValues[1]) {
          serialFromQuery = positionalValues[1];
        }
      }
    }
  } catch (err) {
    console.warn('Unable to parse company/serialNumber from query string:', err);
  }

  let customerFromPath = '';
  let serialFromPath = '';

  try {
    const rawSegments = (loc.pathname || '').split('/').filter(Boolean);
    if (rawSegments.length > 0) {
      const normalizedSegments =
        rawSegments[0].toLowerCase() === 'form' ? rawSegments.slice(1) : rawSegments;

      customerFromPath = sanitizePathSegment(normalizedSegments[0] || '', 150);
      serialFromPath = sanitizePathSegment(normalizedSegments[1] || '', 150);
    }
  } catch (err) {
    console.warn('Unable to parse company/serialNumber from URL path:', err);
  }

  return {
    company: companyFromQuery || customerFromPath,
    serialNumber: serialFromQuery || serialFromPath,
  };
};

const UserForm = () => {
  const [lang, setLang] = useState('VIE');
  const [showLangMenu, setShowLangMenu] = useState(false);

  const [formData, setFormData] = useState({
    subject: '',
    requester: '',
    company: '',
    serialNumber: '',
    email: '',
    note: '',
    isMesRelated: false,
    attachments: [],
  });

  const [filePreviews, setFilePreviews] = useState([]);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [isReviewing, setIsReviewing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [snackbar, setSnackbar] = useState({ show: false, text: '', type: '' });

  const [submittedTicket, setSubmittedTicket] = useState(null);
  const [copied, setCopied] = useState(false);

  const topRef = useRef(null);
  const fileInputRef = useRef(null);
  const langMenuRef = useRef(null);
  const editorRef = useRef(null);

  // Auto-populate company & serialNumber from query string or URL path (/customer/serialnumber)
  useEffect(() => {
    const { company, serialNumber } = extractCompanyAndSerialFromLocation(window.location);
    if (!company && !serialNumber) return;

    setFormData((prev) => ({
      ...prev,
      company: prev.company ? prev.company : company,
      serialNumber: prev.serialNumber ? prev.serialNumber : serialNumber,
    }));
  }, []);

  // Handle image resize and right-click scale context menu inside the rich text editor
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;

    let activeImage = null;
    let isResizing = false;
    let startX, startWidth;

    const removeOverlay = () => {
      const existing = document.getElementById('image-resizer-overlay');
      if (existing) existing.remove();
      const contextMenu = document.getElementById('image-context-menu');
      if (contextMenu) contextMenu.remove();
      if (activeImage) {
        activeImage.style.outline = 'none';
        activeImage = null;
      }
    };

    const createResizerOverlay = (img) => {
      removeOverlay();
      activeImage = img;
      img.style.outline = '2px solid #6CBC6C';

      const overlay = document.createElement('div');
      overlay.id = 'image-resizer-overlay';
      overlay.style.position = 'absolute';
      overlay.style.border = '1px dashed #6CBC6C';
      overlay.style.pointerEvents = 'none';

      const updateOverlayPosition = () => {
        const rect = img.getBoundingClientRect();
        const editorRect = editor.getBoundingClientRect();
        overlay.style.top = `${rect.top - editorRect.top + editor.scrollTop}px`;
        overlay.style.left = `${rect.left - editorRect.left + editor.scrollLeft}px`;
        overlay.style.width = `${rect.width}px`;
        overlay.style.height = `${rect.height}px`;
      };

      updateOverlayPosition();
      editor.style.position = 'relative';
      editor.appendChild(overlay);

      const handle = document.createElement('div');
      handle.className = 'resize-handle';
      handle.style.position = 'absolute';
      handle.style.width = '10px';
      handle.style.height = '10px';
      handle.style.backgroundColor = '#6CBC6C';
      handle.style.right = '-5px';
      handle.style.bottom = '-5px';
      handle.style.cursor = 'se-resize';
      handle.style.pointerEvents = 'auto';
      overlay.appendChild(handle);

      handle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        isResizing = true;
        startX = e.clientX;
        startWidth = img.clientWidth;

        const onMouseMove = (moveEvent) => {
          if (!isResizing) return;
          const currentX = moveEvent.clientX;
          const diffX = currentX - startX;
          const newWidth = Math.max(50, startWidth + diffX);
          img.style.width = `${newWidth}px`;
          img.style.height = 'auto';
          updateOverlayPosition();
        };

        const onMouseUp = () => {
          isResizing = false;
          window.removeEventListener('mousemove', onMouseMove);
          window.removeEventListener('mouseup', onMouseUp);
          handleChange('note', editor.innerHTML);
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
      });
    };

    const handleEditorClick = (e) => {
      if (e.target.tagName !== 'IMG') {
        removeOverlay();
      }
    };

    const handleEditorContextMenu = (e) => {
      if (e.target.tagName === 'IMG') {
        e.preventDefault();
        createResizerOverlay(e.target);

        const existingMenu = document.getElementById('image-context-menu');
        if (existingMenu) existingMenu.remove();

        const menu = document.createElement('div');
        menu.id = 'image-context-menu';
        menu.style.position = 'fixed';
        menu.style.top = `${e.clientY}px`;
        menu.style.left = `${e.clientX}px`;
        menu.style.backgroundColor = '#ffffff';
        menu.style.border = '1px solid #cbd5e1';
        menu.style.borderRadius = '6px';
        menu.style.boxShadow = '0 4px 12px rgba(0,0,0,0.15)';
        menu.style.zIndex = '1000';
        menu.style.padding = '4px 0';
        menu.style.minWidth = '140px';

        const scales = [
          { label: 'Scale 50%', width: '50%' },
          { label: 'Scale 75%', width: '75%' },
          { label: 'Scale 90% (Chuẩn)', width: '90%' },
          { label: 'Scale 100% (Gốc)', width: '100%' },
        ];

        scales.forEach((item) => {
          const btn = document.createElement('div');
          btn.innerText = item.label;
          btn.style.padding = '8px 14px';
          btn.style.fontSize = '13px';
          btn.style.cursor = 'pointer';
          btn.style.color = '#334155';
          btn.onmouseover = () => { btn.style.backgroundColor = '#f1f5f9'; };
          btn.onmouseout = () => { btn.style.backgroundColor = 'transparent'; };
          btn.onclick = () => {
            e.target.style.width = item.width;
            e.target.style.height = 'auto';
            menu.remove();
            handleChange('note', editor.innerHTML);
          };
          menu.appendChild(btn);
        });

        document.body.appendChild(menu);

        const closeMenu = (evt) => {
          if (!menu.contains(evt.target)) {
            menu.remove();
            document.removeEventListener('click', closeMenu);
          }
        };
        setTimeout(() => document.addEventListener('click', closeMenu), 0);
      }
    };

    editor.addEventListener('click', handleEditorClick);
    editor.addEventListener('contextmenu', handleEditorContextMenu);

    return () => {
      editor.removeEventListener('click', handleEditorClick);
      editor.removeEventListener('contextmenu', handleEditorContextMenu);
      removeOverlay();
    };
  }, []);

  const t = {
    VIE: {
      title: 'Web Submit Form',
      requiredNote: '* là phần bắt buộc phải điền',
      requester: 'Tên người yêu cầu',
      company: 'Tên công ty',
      email: 'Email',
      emailNote: '* Vui lòng dùng email thật để nhận phản hồi kịp thời',
      serialNumber: 'Serial Number Máy',
      attachFiles: 'Tệp đính kèm (Ảnh, ZIP, EXE, TXT, PDF...) - Tối đa 20MB',
      selectFiles: 'Chọn tệp đính kèm',
      mesCheck: 'Có phải liên quan tới MES không? (KY-MES, BRM, SECGEM, kbr AutoExport, API)',
      subject: 'Tiêu đề vấn đề',
      description: 'Mô tả lỗi / vấn đề / câu hỏi',
      descPlaceholder: 'Vui lòng mô tả chi tiết vấn đề... (Dán/kéo hình hoặc tệp vào đây sẽ tự thêm vào Tệp đính kèm)',
      imageNotAllowed: 'Hình trong nội dung vừa dán không thể tự thêm. Vui lòng lưu hình và dùng nút "Chọn tệp đính kèm".',
      addedToAttachments: 'Đã thêm vào Tệp đính kèm',
      submit: 'Gửi',
      submitting: 'Đang gửi yêu cầu...',
      reviewTitle: 'Kiểm tra lại thông tin',
      back: 'Quay lại',
      send: 'Send',
      successMsg: 'Gửi thông tin thành công!',
      errorMsg: 'Có lỗi xảy ra',
      warningMsg: 'Vui lòng điền đầy đủ các trường bắt buộc (*)',
      fileSizeError: 'Tệp vượt quá giới hạn 20MB cho phép!',
      confirmTitle: 'Xác nhận',
      confirmDesc: 'Bạn chưa đính kèm tệp hay hình ảnh nào. Bạn có muốn tiếp tục không?',
      cancel: 'Hủy',
      ok: 'OK',
      ticketNum: 'Mã Ticket',
      copyUrl: 'Copy URL Ticket',
      copiedUrl: '✓ Đã Copy URL',
      initLink: 'Đang khởi tạo liên kết ticket...',
      anotherReq: 'Gửi yêu cầu khác',
      attachedFilesLabel: 'Tệp đính kèm',
      countLabel: 'tệp',
      none: '(Không có)'
    },
    ENG: {
      title: 'Web Submit Form',
      requiredNote: '* Required fields',
      requester: 'Requester Name',
      company: 'Company Name',
      email: 'Email',
      emailNote: '* Please use a valid email for timely feedback',
      serialNumber: 'Machine Serial Number',
      attachFiles: 'Attachments (Images, ZIP, EXE, TXT, PDF...) - Max 20MB',
      selectFiles: 'Select Files',
      mesCheck: 'MES issue? (KY-MES, BRM, SECGEM, kbr AutoExport, API)',
      subject: 'Subject',
      description: 'Description / Issue Details',
      descPlaceholder: 'Please describe the problem... (Pasted/dropped images or files are added to Attachments)',
      imageNotAllowed: 'Images in the pasted content cannot be added automatically. Please save them and use "Select Files".',
      addedToAttachments: 'Added to Attachments',
      submit: 'Submit',
      submitting: 'Submitting...',
      reviewTitle: 'Review Information',
      back: 'Back',
      send: 'Send',
      successMsg: 'Submission successful!',
      errorMsg: 'An error occurred',
      warningMsg: 'Please fill in all required fields (*)',
      fileSizeError: 'File size exceeds the 20MB limit!',
      confirmTitle: 'Confirmation',
      confirmDesc: 'No files or images attached. Do you want to continue?',
      cancel: 'Cancel',
      ok: 'OK',
      ticketNum: 'Ticket Number',
      copyUrl: 'Copy URL Ticket',
      copiedUrl: '✓ URL Copied',
      initLink: 'Initializing ticket link...',
      anotherReq: 'Submit Another Request',
      attachedFilesLabel: 'Attached Files',
      countLabel: 'files',
      none: '(None)'
    },
    CHN: {
      title: '网页提交表单',
      requiredNote: '* 为必填项',
      requester: '提单人',
      company: '公司名称',
      email: 'Email',
      emailNote: '* 请使用真实邮箱以便及时收到回复',
      serialNumber: '机器 Serial Number',
      attachFiles: '附件 (图片, ZIP, EXE, TXT等) - 最大 20MB',
      selectFiles: '选择文件',
      mesCheck: '是否与 MES 相关？ (KY-MES, BRM, SECGEM, kbr AutoExport, API)',
      subject: '主题',
      description: '问题描述',
      descPlaceholder: '请详细描述您遇到的问题... (粘贴/拖入的图片或文件将自动添加到附件)',
      imageNotAllowed: '粘贴内容中的图片无法自动添加，请保存图片后使用“选择文件”上传。',
      addedToAttachments: '已添加到附件',
      submit: '提交',
      submitting: '正在提交...',
      reviewTitle: '确认信息',
      back: '返回',
      send: '发送',
      successMsg: '提交成功！',
      errorMsg: '发生错误',
      warningMsg: '请填写所有必填字段 (*)',
      fileSizeError: '文件大小超过 20MB 限制！',
      confirmTitle: '确认',
      confirmDesc: '您尚未附加任何文件或图片。是否继续？',
      cancel: '取消',
      ok: '确定',
      ticketNum: '工单号',
      copyUrl: '复制 URL Ticket',
      copiedUrl: '✓ 已复制链接',
      initLink: '正在初始化工单链接...',
      anotherReq: '提交其他请求',
      attachedFilesLabel: '附件',
      countLabel: '个',
      none: '(无)'
    },
    KOR: {
      title: '웹 제출 양식',
      requiredNote: '* 필수 입력 항목',
      requester: '요청자 이름',
      company: '회사명',
      email: 'Email',
      emailNote: '* 신속한 피드백을 위해 실제 유효한 이메일을 입력해 주세요',
      serialNumber: '장비 Serial Number',
      attachFiles: '첨부파일 (이미지, ZIP, EXE, TXT 등) - 최대 20MB',
      selectFiles: '파일 선택',
      mesCheck: 'MES 관련 이슈인가요? (KY-MES, BRM, SECGEM, kbr AutoExport, API)',
      subject: '제목',
      description: '문제 설명',
      descPlaceholder: '문제 설명을 입력하세요... (붙여넣거나 끌어온 이미지/파일은 첨부파일에 자동 추가됩니다)',
      imageNotAllowed: '붙여넣은 내용의 이미지는 자동으로 추가할 수 없습니다. 이미지를 저장한 후 "파일 선택"을 이용해 주세요.',
      addedToAttachments: '첨부파일에 추가되었습니다',
      submit: '제출',
      submitting: '제출 중...',
      reviewTitle: '정보 확인',
      back: '뒤로',
      send: '보내기',
      successMsg: '성공적으로 제출되었습니다!',
      errorMsg: '오류가 발생했습니다',
      warningMsg: '필수 항목(*)을 모두 입력해 주세요.',
      fileSizeError: '파일 크기가 20MB를 초과했습니다!',
      confirmTitle: '확인',
      confirmDesc: '첨부된 파일이나 이미지가 없습니다. 계속하시겠습니까?',
      cancel: '취소',
      ok: '확인',
      ticketNum: 'Ticket 번호',
      copyUrl: 'Copy URL Ticket',
      copiedUrl: '✓ URL 복사됨',
      initLink: 'Ticket 링크 초기화 중...',
      anotherReq: '다른 요청 제출하기',
      attachedFilesLabel: '첨부 파일',
      countLabel: '개',
      none: '(없음)'
    }
  };

  const currentTexts = t[lang];

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (langMenuRef.current && !langMenuRef.current.contains(event.target)) {
        setShowLangMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const showSnackbarMsg = (text, type = 'success') => {
    setSnackbar({ show: true, text, type });
    setTimeout(() => {
      setSnackbar({ show: false, text: '', type: '' });
    }, 3000);
  };

  const scrollToTop = () => {
    if (topRef.current) {
      topRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  // Returns true if the file was accepted, false if it was rejected (too large)
  const handleProcessFile = (file) => {
    const MAX_SIZE = 20 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      showSnackbarMsg(currentTexts.fileSizeError, 'error');
      return false;
    }

    const reader = new FileReader();
    reader.onload = (uploadEvent) => {
      const base64Content = uploadEvent.target.result;
      const isImage = isImageAttachment(file.name, file.type);

      setFilePreviews((prev) => [...prev, { name: file.name, type: isImage ? 'image' : 'file', preview: isImage ? base64Content : file.name }]);
      setFormData((prev) => ({
        ...prev,
        attachments: [
          ...prev.attachments,
          { name: file.name, type: file.type || 'application/octet-stream', content: base64Content }
        ],
      }));
    };
    reader.readAsDataURL(file);
    return true;
  };

  const handleFileChange = (e) => {
    const files = Array.from(e.target.files);
    if (files.length === 0) return;
    files.forEach((file) => handleProcessFile(file));
    e.target.value = '';
  };

  // Add files pasted/dropped into the description to the attachment list (same flow as the attach button)
  const addFilesToAttachments = (files) => {
    let added = 0;
    let rejected = 0;
    files.forEach((file) => {
      if (handleProcessFile(file)) added += 1;
      else rejected += 1;
    });
    if (rejected > 0) {
      showSnackbarMsg(currentTexts.fileSizeError, 'error');
    } else if (added > 0) {
      showSnackbarMsg(`${currentTexts.addedToAttachments} (${added})`, 'success');
    }
  };

  // Clipboard screenshots are always named "image.png" -> give them a unique, readable name
  const renamePastedImage = (file, index) => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const subtype = (file.type.split('/')[1] || 'png').toLowerCase();
    const ext = subtype === 'jpeg' ? 'jpg' : subtype.replace(/[^a-z0-9]/g, '') || 'png';
    return new File([file], `pasted_image_${stamp}_${index + 1}.${ext}`, { type: file.type });
  };

  // Images are not kept inside the description: pasted files go to the attachment list instead.
  const handleEditorPaste = (e) => {
    const clipboard = e.clipboardData;
    if (!clipboard) return;

    const files = Array.from(clipboard.items || [])
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter(Boolean);
    const plainText = clipboard.getData('text/plain') || '';
    const hasImageInHtml = /<img[\s>]/i.test(clipboard.getData('text/html') || '');

    if (files.length === 0 && !hasImageInHtml) return; // normal text paste

    const hasNonImageFile = files.some((f) => !f.type.startsWith('image/'));
    if (files.length > 0 && (hasNonImageFile || !plainText.trim())) {
      // Real file(s) copied from Explorer, a screenshot, or "Copy image" from a browser -> attach them
      e.preventDefault();
      addFilesToAttachments(files.map((f, i) => (f.type.startsWith('image/') ? renamePastedImage(f, i) : f)));
      return;
    }

    // Text copied from Excel/Word (the extra image Office adds is just a rendering of the selection):
    // keep the browser's normal rich-text paste so tables/formatting are preserved
    if (!hasImageInHtml) return;

    // Copied content contains <img> (links, not files) -> paste the text only and warn
    e.preventDefault();
    if (plainText) {
      document.execCommand('insertText', false, plainText);
    }
    showSnackbarMsg(currentTexts.imageNotAllowed, 'warning');
  };

  // Dragging files into the description adds them to the attachment list
  const handleEditorDrop = (e) => {
    const dt = e.dataTransfer;
    if (!dt) return;

    const files = Array.from(dt.files || []);
    if (files.length > 0) {
      e.preventDefault();
      addFilesToAttachments(files);
      return;
    }

    // Image dragged from another web page (no actual file) -> block it
    if (/<img[\s>]/i.test(dt.getData('text/html') || '')) {
      e.preventDefault();
      showSnackbarMsg(currentTexts.imageNotAllowed, 'warning');
    }
  };

  const formatText = (command, value = null) => {
    document.execCommand(command, false, value);
    if (editorRef.current) {
      editorRef.current.focus();
      handleChange('note', editorRef.current.innerHTML);
    }
  };

  const handleRemoveFile = (indexToRemove) => {
    setFormData((prev) => ({
      ...prev,
      attachments: prev.attachments.filter((_, index) => index !== indexToRemove),
    }));
    setFilePreviews((prev) => prev.filter((_, index) => index !== indexToRemove));
  };

  const executeSubmit = async () => {
    if (isSubmitting) return;

    setIsSubmitting(true);
    try {
      // Split attachments: image extensions -> images, everything else (zip, txt, exe, pdf...) -> attachments.
      // (Pasting images into the description is blocked, so all images come from the attachment button.)
      const imageFiles = [];
      const otherFiles = [];
      formData.attachments.forEach((file) => {
        const item = { name: file.name, type: file.type, content: file.content };
        if (isImageAttachment(file.name, file.type)) {
          imageFiles.push(item);
        } else {
          otherFiles.push(item);
        }
      });

      const payload = {
        zaloId: 'NA',
        platform: '#KYV_WebForm',
        subject: formData.subject,
        requester: formData.requester,
        company: formData.company,
        serialNumber: formData.serialNumber,
        email: formData.email,
        isMesRelated: formData.isMesRelated,
        note: formData.note.trim(),
        images: imageFiles,
        attachments: otherFiles
      };

      const response = await fetch('https://kyv.kyv-helpdesk.workers.dev/submit-helpdesk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const responseText = await response.text();

      if (!response.ok) {
        throw new Error(`Server error (${response.status}): ${responseText}`);
      }

      let resultData = {};
      try {
        resultData = JSON.parse(responseText);
      } catch (e) {
        console.warn("Failed to parse JSON response from server");
      }

      const ticketNum = resultData.ticketNumber || 'N/A';
      const ticketUrl = ticketNum !== 'N/A'
        ? `https://help.kohyoung.com/a/tickets/${ticketNum}`
        : (resultData.ticketUrl || '');

      setSubmittedTicket({
        ticketNumber: ticketNum,
        ticketUrl: ticketUrl
      });

      showSnackbarMsg(currentTexts.successMsg, 'success');

      setFormData({ subject: '', requester: '', company: '', serialNumber: '', email: '', note: '', isMesRelated: false, attachments: [] });
      setFilePreviews([]);
      if (editorRef.current) editorRef.current.innerHTML = '';
      setCopied(false);
      setIsReviewing(false);
      scrollToTop();
    } catch (error) {
      console.error('Submit error details in executeSubmit:', error);
      showSnackbarMsg(`${currentTexts.errorMsg}: ${error.message || ''}`, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = () => {
    if (!formData.requester || !formData.company || !formData.email || !formData.subject || !formData.note) {
      showSnackbarMsg(currentTexts.warningMsg, 'warning');
      return;
    }

    if (formData.attachments.length === 0 && !formData.note.includes('<img')) {
      setShowConfirmModal(true);
    } else {
      setIsReviewing(true);
      setTimeout(scrollToTop, 50);
    }
  };

  const handleCopyUrl = () => {
    if (submittedTicket && submittedTicket.ticketUrl) {
      navigator.clipboard.writeText(submittedTicket.ticketUrl)
        .then(() => {
          setCopied(true);
          showSnackbarMsg(currentTexts.copiedUrl, 'success');
          setTimeout(() => setCopied(false), 2500);
        })
        .catch(err => {
          console.error('Failed to copy ticket URL:', err);
        });
    }
  };

  const handleResetForm = () => {
    setSubmittedTicket(null);
    setCopied(false);
    if (editorRef.current) editorRef.current.innerHTML = '';
    scrollToTop();
  };

  const inputStyle = {
    width: '100%',
    padding: '8px 10px',
    borderRadius: '6px',
    border: '1px solid #cbd5e1',
    boxSizing: 'border-box',
    outline: 'none',
    fontSize: '15px'
  };

  const labelStyle = {
    display: 'block',
    fontSize: '13px',
    fontWeight: '600',
    marginBottom: '3px',
    color: '#333'
  };

  return (
    <div style={{ backgroundColor: '#f4f6f5', minHeight: '100vh', padding: '12px 8px', boxSizing: 'border-box' }}>
      <div ref={topRef} />

      {snackbar.show && (
        <div style={{
          position: 'fixed', top: '16px', left: '50%', transform: 'translateX(-50%)',
          backgroundColor: snackbar.type === 'error' ? '#ef4444' : snackbar.type === 'warning' ? '#f59e0b' : '#6CBC6C',
          color: '#fff', padding: '9px 18px', borderRadius: '6px', zIndex: 1000, fontWeight: 'bold', boxShadow: '0 4px 6px rgba(0,0,0,0.1)'
        }}>
          {snackbar.text}
        </div>
      )}

      {showConfirmModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 999, padding: '15px', boxSizing: 'border-box' }}>
          <div style={{ backgroundColor: '#fff', padding: '20px', borderRadius: '8px', width: '100%', maxWidth: '400px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)', boxSizing: 'border-box' }}>
            <h3 style={{ margin: '0 0 8px 0', fontSize: '17px', color: '#333' }}>{currentTexts.confirmTitle}</h3>
            <p style={{ margin: '0 0 16px 0', color: '#666', fontSize: '14px', lineHeight: '1.45' }}>{currentTexts.confirmDesc}</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button onClick={() => setShowConfirmModal(false)} style={{ padding: '7px 14px', border: '1px solid #ccc', background: '#fff', borderRadius: '4px', cursor: 'pointer' }}>{currentTexts.cancel}</button>
              <button onClick={() => { setShowConfirmModal(false); setIsReviewing(true); setTimeout(scrollToTop, 50); }} style={{ padding: '7px 14px', background: '#6CBC6C', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>{currentTexts.ok}</button>
            </div>
          </div>
        </div>
      )}

      <div style={{ width: '100%', maxWidth: '650px', margin: '0 auto', backgroundColor: '#ffffff', padding: '16px', borderRadius: '12px', boxShadow: '0 4px 16px rgba(0,0,0,0.08)', textAlign: 'left', boxSizing: 'border-box' }}>

        <div style={{ position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'center', marginBottom: '10px' }}>
          <img src={kohyoungLogo} alt="Kohyoung Logo" style={{ height: '36px', objectFit: 'contain' }} />

          <div ref={langMenuRef} style={{ position: 'absolute', right: 0 }}>
            <button
              type="button"
              onClick={() => setShowLangMenu(!showLangMenu)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '5px 9px',
                fontSize: '12px',
                fontWeight: 'bold',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#f8fafc',
                color: '#334155',
                cursor: 'pointer',
                boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
              }}
            >
              🌐 {lang} ▾
            </button>

            {showLangMenu && (
              <div style={{
                position: 'absolute',
                right: 0,
                top: 'calc(100% + 4px)',
                backgroundColor: '#ffffff',
                border: '1px solid #cbd5e1',
                borderRadius: '6px',
                boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                zIndex: 50,
                minWidth: '80px'
              }}>
                {['VIE', 'ENG', 'CHN', 'KOR'].map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => {
                      setLang(item);
                      setShowLangMenu(false);
                    }}
                    style={{
                      padding: '7px 12px',
                      fontSize: '12px',
                      fontWeight: lang === item ? 'bold' : 'normal',
                      border: 'none',
                      backgroundColor: lang === item ? '#6CBC6C' : 'transparent',
                      color: lang === item ? '#ffffff' : '#334155',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background 0.15s'
                    }}
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <h2 style={{ textAlign: 'center', color: '#2c3e50', fontWeight: 'bold', margin: '0 0 3px 0', fontSize: '19px' }}>
          KYV Helpdesk <span style={{ color: '#6CBC6C' }}>{currentTexts.title}</span>
        </h2>

        <div style={{ marginBottom: '14px', textAlign: 'center' }}>
          <span style={{ fontSize: '11px', color: '#7f8c8d', fontStyle: 'italic', display: 'block', padding: '0 5px' }}>
            {currentTexts.requiredNote}
          </span>
        </div>

        {submittedTicket ? (
          <div style={{ textAlign: 'center', padding: '10px 0' }}>
            <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '14px', marginBottom: '16px', textAlign: 'left' }}>
              <div style={{ marginBottom: '10px', fontSize: '14px' }}>
                <b>{currentTexts.ticketNum}:</b> <span style={{ color: '#6CBC6C', fontWeight: 'bold' }}>{submittedTicket.ticketNumber}</span>
              </div>
              {submittedTicket.ticketUrl ? (
                <div>
                  <div style={{ fontSize: '14px', wordBreak: 'break-all', marginBottom: '8px', color: '#334155', userSelect: 'all', cursor: 'default' }}>
                    {submittedTicket.ticketUrl}
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    style={{
                      padding: '6px 12px',
                      backgroundColor: '#6CBC6C',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '4px',
                      fontSize: '12px',
                      fontWeight: 'bold',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px'
                    }}
                  >
                    {copied ? currentTexts.copiedUrl : currentTexts.copyUrl}
                  </button>
                </div>
              ) : (
                <div style={{ fontSize: '13px', color: '#888', fontStyle: 'italic' }}>{currentTexts.initLink}</div>
              )}
            </div>

            <button
              onClick={handleResetForm}
              style={{ width: '100%', padding: '11px', backgroundColor: '#6CBC6C', color: '#ffffff', fontWeight: 'bold', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '15px' }}
            >
              {currentTexts.anotherReq}
            </button>
          </div>
        ) : isReviewing ? (
          <div style={{ opacity: isSubmitting ? 0.6 : 1, pointerEvents: isSubmitting ? 'none' : 'auto' }}>
            <div style={{ marginBottom: '12px', textAlign: 'center' }}>
              <h3 style={{ color: '#333', fontWeight: 'bold', margin: 0, fontSize: '16px' }}>{currentTexts.reviewTitle}</h3>
            </div>

            <div style={{ marginBottom: '14px', padding: '12px', backgroundColor: '#f9f9f9', borderRadius: '8px', border: '1px solid #e0e0e0', wordBreak: 'break-word', boxSizing: 'border-box' }}>
              <div style={{ marginBottom: '5px', fontSize: '13px' }}><b>{currentTexts.requester}:</b> {formData.requester}</div>
              <div style={{ marginBottom: '5px', fontSize: '13px' }}><b>{currentTexts.company}:</b> {formData.company}</div>
              <div style={{ marginBottom: '5px', fontSize: '13px' }}><b>Email:</b> {formData.email}</div>
              <div style={{ marginBottom: '5px', fontSize: '13px' }}><b>Serial Number:</b> {formData.serialNumber || currentTexts.none}</div>
              <div style={{ marginBottom: '5px', fontSize: '13px' }}><b>MES:</b> {formData.isMesRelated ? 'Yes / 是 / 예' : 'No / 否 / 아니오'}</div>
              <div style={{ marginBottom: '5px', fontSize: '13px' }}><b>{currentTexts.subject}:</b> {formData.subject}</div>
              <div style={{ marginBottom: '6px', fontSize: '13px' }}><b>{currentTexts.description}:</b> <div dangerouslySetInnerHTML={{ __html: formData.note }} style={{ marginTop: '3px' }} /></div>

              <div>
                <span style={{ fontSize: '13px' }}><b>{currentTexts.attachedFilesLabel}:</b> {filePreviews.length} {currentTexts.countLabel}</span>
                {filePreviews.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '5px' }}>
                    {filePreviews.map((item, index) => (
                      item.type === 'image' ? (
                        <img key={index} src={item.preview} alt={`preview-${index}`} style={{ width: '56px', height: '56px', objectFit: 'cover', borderRadius: '6px', border: '1px solid #ccc' }} />
                      ) : (
                        <div key={index} style={{ padding: '5px 8px', backgroundColor: '#e2e8f0', borderRadius: '6px', fontSize: '12px', color: '#334155', border: '1px solid #cbd5e1' }}>
                          📄 {item.name}
                        </div>
                      )
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => { setIsReviewing(false); setTimeout(scrollToTop, 50); }}
                style={{ flex: 1, padding: '10px', backgroundColor: '#4b5563', color: '#ffffff', fontWeight: 'bold', border: 'none', borderRadius: '6px', cursor: isSubmitting ? 'not-allowed' : 'pointer' }}
              >
                {currentTexts.back}
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={executeSubmit}
                style={{ flex: 1, padding: '10px', backgroundColor: isSubmitting ? '#93c5fd' : '#6CBC6C', color: '#ffffff', fontWeight: 'bold', border: 'none', borderRadius: '6px', cursor: isSubmitting ? 'wait' : 'pointer' }}
              >
                {isSubmitting ? currentTexts.submitting : currentTexts.send}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <div style={{ marginBottom: '10px' }}>
              <label style={labelStyle}>
                {currentTexts.requester} *
              </label>
              <input type="text" value={formData.requester} onChange={(e) => handleChange('requester', e.target.value)} style={inputStyle} />
            </div>

            <div style={{ marginBottom: '10px' }}>
              <label style={labelStyle}>
                {currentTexts.company} *
              </label>
              <input type="text" value={formData.company} onChange={(e) => handleChange('company', e.target.value)} style={inputStyle} />
            </div>

            <div style={{ marginBottom: '10px' }}>
              <label style={labelStyle}>
                Email *
              </label>
              <input type="email" value={formData.email} onChange={(e) => handleChange('email', e.target.value)} style={inputStyle} />
              <span style={{ fontSize: '11px', color: '#666', fontStyle: 'italic', marginTop: '2px', display: 'block' }}>
                {currentTexts.emailNote}
              </span>
            </div>

            <div style={{ marginBottom: '10px' }}>
              <label style={labelStyle}>
                {currentTexts.serialNumber}
              </label>
              <input type="text" value={formData.serialNumber} onChange={(e) => handleChange('serialNumber', e.target.value)} style={inputStyle} />
            </div>

            <div style={{ marginBottom: '10px' }}>
              <label style={labelStyle}>
                {currentTexts.attachFiles}
              </label>
              <input
                type="file"
                ref={fileInputRef}
                multiple
                onChange={handleFileChange}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current && fileInputRef.current.click()}
                style={{ marginBottom: filePreviews.length > 0 ? '6px' : '0', backgroundColor: '#e2e8f0', color: '#1e293b', fontWeight: 'bold', width: '100%', padding: '8px', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '13px' }}
              >
                {currentTexts.selectFiles}
              </button>

              {filePreviews.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {filePreviews.map((item, index) => (
                    item.type === 'image' ? (
                      <div key={index} style={{ position: 'relative', width: '60px', height: '60px', display: 'inline-block' }}>
                        <img src={item.preview} alt={`upload-${index}`} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '6px', border: '1px solid #ddd' }} />
                        <button type="button" onClick={() => handleRemoveFile(index)} style={{ position: 'absolute', top: '-4px', right: '-4px', background: 'red', color: 'white', border: 'none', borderRadius: '50%', width: '18px', height: '18px', cursor: 'pointer', lineHeight: '16px', textAlign: 'center', fontSize: '11px' }}>×</button>
                      </div>
                    ) : (
                      <div key={index} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', padding: '6px 22px 6px 8px', backgroundColor: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '12px', color: '#334155' }}>
                        <span>📄 {item.name}</span>
                        <button type="button" onClick={() => handleRemoveFile(index)} style={{ position: 'absolute', top: '1px', right: '4px', background: 'transparent', color: '#ef4444', border: 'none', cursor: 'pointer', fontWeight: 'bold', fontSize: '13px' }}>×</button>
                      </div>
                    )
                  ))}
                </div>
              )}
            </div>

            <div style={{ marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }} onClick={() => handleChange('isMesRelated', !formData.isMesRelated)}>
              <input
                type="checkbox"
                checked={formData.isMesRelated}
                onChange={(e) => handleChange('isMesRelated', e.target.checked)}
                style={{ width: '18px', height: '18px', cursor: 'pointer', accentColor: '#6CBC6C', flexShrink: 0 }}
              />
              <span style={{ fontSize: '13px', fontWeight: '500', color: '#333', lineHeight: '1.35' }}>
                {currentTexts.mesCheck}
              </span>
            </div>

            <div style={{ marginBottom: '10px' }}>
              <label style={labelStyle}>
                {currentTexts.subject} *
              </label>
              <input type="text" value={formData.subject} onChange={(e) => handleChange('subject', e.target.value)} style={inputStyle} />
            </div>

            <div style={{ marginBottom: '14px' }}>
              <label style={labelStyle}>
                {currentTexts.description} *
              </label>

              <div style={{ border: '1px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden', backgroundColor: '#fff' }}>
                <div style={{ display: 'flex', gap: '5px', padding: '5px 8px', backgroundColor: '#f8fafc', borderBottom: '1px solid #cbd5e1', alignItems: 'center', flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => formatText('bold')} title="Bold" style={{ padding: '3px 7px', fontWeight: 'bold', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}>B</button>
                  <button type="button" onClick={() => formatText('italic')} title="Italic" style={{ padding: '3px 7px', fontStyle: 'italic', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}>I</button>
                  <span style={{ color: '#cbd5e1' }}>|</span>
                  <span style={{ fontSize: '12px', color: '#555', fontWeight: '600' }}>Color:</span>
                  <button type="button" onClick={() => formatText('foreColor', '#000000')} title="Đen" style={{ width: '16px', height: '16px', backgroundColor: '#000000', border: '1px solid #ccc', borderRadius: '3px', cursor: 'pointer' }} />
                  <button type="button" onClick={() => formatText('foreColor', '#dc2626')} title="Đỏ" style={{ width: '16px', height: '16px', backgroundColor: '#dc2626', border: '1px solid #ccc', borderRadius: '3px', cursor: 'pointer' }} />
                  <button type="button" onClick={() => formatText('foreColor', '#2563eb')} title="Xanh dương" style={{ width: '16px', height: '16px', backgroundColor: '#2563eb', border: '1px solid #ccc', borderRadius: '3px', cursor: 'pointer' }} />
                  <button type="button" onClick={() => formatText('foreColor', '#16a34a')} title="Xanh lá" style={{ width: '16px', height: '16px', backgroundColor: '#16a34a', border: '1px solid #ccc', borderRadius: '3px', cursor: 'pointer' }} />
                  <button type="button" onClick={() => formatText('foreColor', '#d97706')} title="Cam" style={{ width: '16px', height: '16px', backgroundColor: '#d97706', border: '1px solid #ccc', borderRadius: '3px', cursor: 'pointer' }} />
                </div>

                <div
                  ref={editorRef}
                  contentEditable={true}
                  onInput={(e) => handleChange('note', e.currentTarget.innerHTML)}
                  onPaste={handleEditorPaste}
                  onDrop={handleEditorDrop}
                  data-placeholder={currentTexts.descPlaceholder}
                  style={{
                    width: '100%',
                    minHeight: '200px',
                    maxHeight: '420px',
                    overflowY: 'auto',
                    padding: '10px',
                    boxSizing: 'border-box',
                    outline: 'none',
                    fontSize: '15px',
                    fontFamily: 'sans-serif',
                    lineHeight: '1.5'
                  }}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleSubmit}
              style={{ width: '100%', padding: '11px', backgroundColor: '#6CBC6C', color: '#ffffff', fontWeight: 'bold', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '15px' }}
            >
              {currentTexts.submit}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default UserForm;