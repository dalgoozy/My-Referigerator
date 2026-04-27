document.addEventListener('DOMContentLoaded', () => {
    // State
    let recipes = JSON.parse(localStorage.getItem('recipeVault_recipes_v2')) || [];
    let searchTags = [];
    let formIngredientTags = [];
    let editingRecipeId = null;
    
    // 구글 드라이브 동기화 API 주소
    const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycby_Qmq09emz1JsdsXrm32E0bVL7rJHJoI8Ud__lMNIYS1e3aOKcDP1w8JdhC7bJjQzLWA/exec';

    // DOM Elements
    const recipeGrid = document.getElementById('recipe-grid');
    const modal = document.getElementById('add-recipe-modal');
    const btnAddRecipe = document.getElementById('btn-add-recipe');
    const closeBtn = document.querySelector('.close-btn');
    const btnSaveRecipe = document.getElementById('btn-save-recipe');
    
    // Form Elements
    const urlInput = document.getElementById('recipe-url');
    const btnFetchUrl = document.getElementById('btn-fetch-url');
    const titleInput = document.getElementById('recipe-title');
    const imageInput = document.getElementById('recipe-image');
    const imagePreview = document.getElementById('image-preview');
    const imagePreviewContainer = document.getElementById('image-preview-container');
    const notesInput = document.getElementById('recipe-notes');
    
    // Tag Inputs
    const searchIngredientInput = document.getElementById('search-ingredient-input');
    const searchTagsContainer = document.getElementById('search-tags');
    const formIngredientInput = document.getElementById('ingredient-input');
    const formIngredientTagsContainer = document.getElementById('ingredient-tags');

    // Init
    renderRecipes();
    syncFromCloud(); // 클라우드에서 최신 레시피 불러오기

    // 클라우드(구글 드라이브)에서 데이터 가져오기
    async function syncFromCloud() {
        try {
            const btn = document.getElementById('btn-add-recipe');
            const originalText = btn.innerHTML;
            btn.innerHTML = '☁️ 구글 드라이브 동기화 중...';
            
            const res = await fetch(SCRIPT_URL);
            const json = await res.json();
            
            if (json.status === 'success' && Array.isArray(json.data)) {
                // 구글 드라이브가 비어있고 로컬엔 데이터가 있다면, 로컬 데이터를 업로드 (최초 1회 연동용)
                if (json.data.length === 0 && recipes.length > 0) {
                    syncToCloud(recipes);
                } else if (json.data.length > 0) {
                    // 구글 드라이브에 최신 데이터가 있다면 로컬에 덮어쓰기 (아이패드에서 볼 때 유용)
                    recipes = json.data;
                    localStorage.setItem('recipeVault_recipes_v2', JSON.stringify(recipes));
                    renderRecipes();
                }
            }
            btn.innerHTML = originalText;
        } catch(e) {
            console.error('Cloud sync failed:', e);
            // 실패 시 그냥 로컬 데이터로 작동하게 둠
        }
    }

    // 클라우드(구글 드라이브)에 데이터 저장하기
    async function syncToCloud(dataToSync) {
        try {
            await fetch(SCRIPT_URL, {
                method: 'POST',
                // CORS 우회를 위해 반드시 text/plain 으로 전송해야 함
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({ recipes: dataToSync })
            });
        } catch (e) {
            console.error('Failed to save to cloud', e);
        }
    }

    // Event Listeners - Modal
    btnAddRecipe.addEventListener('click', () => {
        resetForm();
        modal.classList.add('active');
    });

    closeBtn.addEventListener('click', () => {
        modal.classList.remove('active');
    });

    // 드래그 시 모달이 닫히는 현상 방지 (mousedown과 mouseup이 모두 배경(modal)일 때만 닫기)
    let isMouseDownOnModal = false;
    modal.addEventListener('mousedown', (e) => {
        if (e.target === modal) {
            isMouseDownOnModal = true;
        } else {
            isMouseDownOnModal = false;
        }
    });

    modal.addEventListener('mouseup', (e) => {
        if (isMouseDownOnModal && e.target === modal) {
            modal.classList.remove('active');
        }
        isMouseDownOnModal = false;
    });

    // Handle Metadata & Ingredient Fetching
    btnFetchUrl.addEventListener('click', async (e) => {
        e.preventDefault();
        let url = urlInput.value.trim();
        if (!url) return alert('먼저 링크를 입력해주세요! 🥺');

        // 네이버 블로그 PC 버전 링크면 모바일 버전으로 변경 (iframe 우회 및 텍스트 파싱을 위해)
        if (url.includes('blog.naver.com') && !url.includes('m.blog.naver.com')) {
            url = url.replace('blog.naver.com', 'm.blog.naver.com');
        }

        btnFetchUrl.textContent = '가져오는 중... ⏳';
        btnFetchUrl.disabled = true;

        let isYouTube = url.includes('youtube.com') || url.includes('youtu.be');
        
        try {
            // 유튜브 특화: noembed로 제목과 썸네일을 먼저 확보
            if (isYouTube) {
                try {
                    const ytRes = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(url)}`);
                    const ytData = await ytRes.json();
                    if (ytData.title) titleInput.value = ytData.title;
                    if (ytData.thumbnail_url) {
                        imageInput.value = ytData.thumbnail_url;
                        updateImagePreview(ytData.thumbnail_url);
                    }
                } catch(e) {}
            }

            let htmlString = '';
            
            // 여러 프록시를 순차적으로 시도하여 차단/오류 발생 시 대처 (Resilience)
            const proxies = [
                `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
                `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`,
                `https://corsproxy.io/?${encodeURIComponent(url)}`
            ];

            let success = false;
            for (let proxy of proxies) {
                try {
                    const res = await fetch(proxy);
                    if (res.ok) {
                        htmlString = await res.text();
                        // 응답이 정상적인 문서 형태인지 가볍게 체크
                        if (htmlString && htmlString.includes('<')) {
                            success = true;
                            break;
                        }
                    }
                } catch (err) {
                    console.log('Proxy failed:', proxy, err);
                }
            }

            if (!success || !htmlString) {
                if (isYouTube && titleInput.value) {
                    btnFetchUrl.textContent = '✨ 재료 & 사진 마법으로 불러오기';
                    btnFetchUrl.disabled = false;
                    alert('유튜브 제목과 썸네일을 불러왔습니다! (유튜브는 보안상 재료 추출이 제한될 수 있습니다.)');
                    return;
                }
                throw new Error('All proxies failed');
            }

            const parser = new DOMParser();
            const doc = parser.parseFromString(htmlString, 'text/html');
            
            // 1. Extract Image
            let image = doc.querySelector('meta[property="og:image"]')?.content;
            if (image) {
                imageInput.value = image;
                updateImagePreview(image);
            }

            // 2. Extract Description & Title if title is empty
            if(!titleInput.value) {
                let title = doc.querySelector('meta[property="og:title"]')?.content;
                if (!title) title = doc.querySelector('title')?.innerText;
                if (title) titleInput.value = title;
            }

            let description = doc.querySelector('meta[property="og:description"]')?.content;
            if (description && !notesInput.value) {
                notesInput.value = description;
            }

            // 3. Heuristic Ingredient Extraction
            let extractedIngredients = new Set();
            
            // 3.1 Try Schema.org JSON-LD (Standard for Recipe sites like 10000recipe, blogs)
            const jsonLds = doc.querySelectorAll('script[type="application/ld+json"]');
            jsonLds.forEach(script => {
                try {
                    const json = JSON.parse(script.innerText);
                    const extractFromJson = (obj) => {
                        if (!obj) return;
                        if (obj['@type'] === 'Recipe' && obj.recipeIngredient) {
                            let ings = Array.isArray(obj.recipeIngredient) ? obj.recipeIngredient : [obj.recipeIngredient];
                            ings.forEach(i => extractedIngredients.add(i.split(/[\s\(0-9]/)[0].trim())); // basic cleanup
                        }
                        if (Array.isArray(obj)) obj.forEach(extractFromJson);
                        else if (typeof obj === 'object') Object.values(obj).forEach(extractFromJson);
                    };
                    extractFromJson(json);
                } catch (e) {}
            });

            // 3.2 Heuristic parsing from text/description (fallback for YouTube etc)
            // 네이버 블로그 본문 파싱을 위한 요소 찾기
            const mainContentText = doc.querySelector('#postViewArea')?.innerText || doc.querySelector('.se-main-container')?.innerText || description || '';

            if (extractedIngredients.size === 0 && mainContentText) {
                const lines = mainContentText.split('\n');
                let inIngredientSection = false;
                for (let line of lines) {
                    if (line.includes('재료') || line.includes('준비물')) {
                        inIngredientSection = true;
                        continue;
                    }
                    if (inIngredientSection) {
                        if (line.trim() === '' || line.includes('만드는') || line.includes('레시피') || line.includes('조리과정')) {
                            inIngredientSection = false;
                        } else {
                            // Extract words that might be ingredients (heuristic)
                            // Strip numbers, units like g, ml, 스푼
                            let cleaned = line.replace(/[0-9]+(g|ml|스푼|큰술|작은술|개|마리|포기|컵|꼬집|T|t|ts)/gi, '').replace(/[\[\]\(\)\-\:\*]/g, '').trim();
                            cleaned.split(',').forEach(item => {
                                let parts = item.split(' ');
                                if(parts[0].length > 1) extractedIngredients.add(parts[0]);
                            });
                        }
                    }
                }
            }

            // Add to form tags
            extractedIngredients.forEach(ing => {
                let cleanIng = ing.replace(/[^가-힣a-zA-Z]/g, '').trim();
                if(cleanIng.length > 1 && !formIngredientTags.includes(cleanIng)) {
                    formIngredientTags.push(cleanIng);
                }
            });

            renderTags(formIngredientTags, formIngredientTagsContainer);
            
            if(!image && extractedIngredients.size === 0) {
                alert('앗! 😅 사이트 구조가 특이해서 자동으로 가져오지 못했어요. 직접 입력 부탁드려요!');
            }

        } catch (error) {
            console.error('Fetch error:', error);
            alert('정보를 불러오는 중 오류가 발생했어요. (링크 보안 설정 때문일 수 있어요) 🥺');
        } finally {
            btnFetchUrl.textContent = '✨ 재료 & 사진 마법으로 불러오기';
            btnFetchUrl.disabled = false;
        }
    });

    imageInput.addEventListener('input', (e) => {
        updateImagePreview(e.target.value);
    });

    function updateImagePreview(url) {
        if (url) {
            imagePreview.src = url;
            imagePreviewContainer.classList.remove('hidden');
        } else {
            imagePreviewContainer.classList.add('hidden');
        }
    }

    // Handle Image Paste (Ctrl+V)
    document.addEventListener('paste', (e) => {
        // 모달창이 열려있을 때만 동작
        if (!modal.classList.contains('active')) return;

        const items = e.clipboardData?.items;
        if (!items) return;

        for (let i = 0; i < items.length; i++) {
            if (items[i].type.indexOf('image') !== -1) {
                e.preventDefault(); // 기본 붙여넣기 텍스트 입력 방지
                const file = items[i].getAsFile();
                
                // 이미지 크기 최적화 및 Base64 변환 (LocalStorage 용량 절약)
                const reader = new FileReader();
                reader.onload = (event) => {
                    const img = new Image();
                    img.onload = () => {
                        const canvas = document.createElement('canvas');
                        let width = img.width;
                        let height = img.height;
                        
                        const MAX_WIDTH = 800; // 최대 가로 픽셀
                        if (width > MAX_WIDTH) {
                            height = Math.floor(height * (MAX_WIDTH / width));
                            width = MAX_WIDTH;
                        }
                        
                        canvas.width = width;
                        canvas.height = height;
                        const ctx = canvas.getContext('2d');
                        ctx.drawImage(img, 0, 0, width, height);
                        
                        // 압축된 Base64 (JPEG, 70% 퀄리티)
                        const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
                        
                        // 현재 커서(포커스)가 어디에 있는지 확인하여 동작 분리
                        const activeEl = document.activeElement;
                        const btnPasteOcr = document.getElementById('btn-paste-ocr');
                        const ingredientInput = document.getElementById('ingredient-input');
                        
                        if (activeEl === ingredientInput || activeEl === btnPasteOcr) {
                            // 재료 관련 영역을 클릭한 상태에서 붙여넣으면 OCR(인공지능) 실행!
                            runOCRAndExtractIngredients(dataUrl);
                        } else {
                            // 그 외의 영역(요리 사진 영역 등)에서 붙여넣으면 메인 요리 사진으로 등록!
                            imageInput.value = dataUrl;
                            updateImagePreview(dataUrl);
                        }
                    };
                    img.src = event.target.result;
                };
                reader.readAsDataURL(file);
                break;
            }
        }
    });

    const btnPasteOcr = document.getElementById('btn-paste-ocr');
    if (btnPasteOcr) {
        btnPasteOcr.addEventListener('click', async () => {
            try {
                const clipboardItems = await navigator.clipboard.read();
                let foundImage = false;
                for (const clipboardItem of clipboardItems) {
                    const imageTypes = clipboardItem.types.filter(type => type.startsWith('image/'));
                    if (imageTypes.length > 0) {
                        foundImage = true;
                        const blob = await clipboardItem.getType(imageTypes[0]);
                        const reader = new FileReader();
                        reader.onload = (event) => {
                            const img = new Image();
                            img.onload = () => {
                                const canvas = document.createElement('canvas');
                                let width = img.width;
                                let height = img.height;
                                const MAX_WIDTH = 800;
                                if (width > MAX_WIDTH) {
                                    height = Math.floor(height * (MAX_WIDTH / width));
                                    width = MAX_WIDTH;
                                }
                                canvas.width = width;
                                canvas.height = height;
                                const ctx = canvas.getContext('2d');
                                ctx.drawImage(img, 0, 0, width, height);
                                runOCRAndExtractIngredients(canvas.toDataURL('image/jpeg', 0.7));
                            };
                            img.src = event.target.result;
                        };
                        reader.readAsDataURL(blob);
                        break;
                    }
                }
                if (!foundImage) {
                    alert('클립보드에 복사된 이미지가 없어요! 재료 부분을 화면 캡쳐(Win+Shift+S)한 뒤 다시 클릭해주세요. 🥺');
                }
            } catch (err) {
                // 권한 문제나 구형 브라우저 등에서 실패 시 안내
                alert('브라우저 설정 때문에 버튼으로 바로 불러올 수 없어요. 대신, 지금 이 버튼을 누른 상태에서 키보드 "Ctrl + V"를 누르면 바로 인식됩니다!');
                btnPasteOcr.focus();
            }
        });
    }

    // Tesseract.js OCR 추출 로직
    async function runOCRAndExtractIngredients(dataUrl) {
        if (typeof Tesseract === 'undefined') return;
        
        const ocrLoading = document.getElementById('ocr-loading');
        if (ocrLoading) ocrLoading.classList.remove('hidden');
        
        try {
            const result = await Tesseract.recognize(dataUrl, 'kor');
            const text = result.data.text;
            
            let extractedIngredients = new Set();
            const lines = text.split('\n');
            let inIngredientSection = false;
            
            for (let line of lines) {
                // OCR 결과 노이즈 제거
                line = line.replace(/ /g, '').length < 3 && !line.includes('재료') ? '' : line;
                
                if (line.includes('재료') || line.includes('준비물')) {
                    inIngredientSection = true;
                    continue;
                }
                
                // 단위를 포함하는 줄은 재료일 확률이 높음
                let isLikelyIngredientLine = /[0-9]+(g|ml|스푼|큰술|작은술|개|마리|포기|컵|꼬집|T|t|ts)/i.test(line);

                if (inIngredientSection || isLikelyIngredientLine) {
                    if (line.includes('만드는') || line.includes('순서') || line.includes('조리과정') || line.includes('레시피')) {
                        inIngredientSection = false;
                        continue;
                    }
                    
                    let cleaned = line.replace(/[0-9\.]+(g|ml|스푼|큰술|작은술|개|마리|포기|컵|꼬집|T|t|ts|약간|적당량)/gi, '')
                                      .replace(/[\[\]\(\)\-\:\*]/g, ' ')
                                      .trim();
                    
                    cleaned.split(/,|\s+/).forEach(item => {
                        let pureWord = item.replace(/[^가-힣a-zA-Z]/g, '').trim();
                        if(pureWord.length > 1) extractedIngredients.add(pureWord);
                    });
                }
            }

            let count = 0;
            extractedIngredients.forEach(ing => {
                if(!formIngredientTags.includes(ing)) {
                    formIngredientTags.push(ing);
                    count++;
                }
            });

            if (count > 0) {
                renderTags(formIngredientTags, formIngredientTagsContainer);
            }
        } catch (err) {
            console.error('OCR Error:', err);
        } finally {
            if (ocrLoading) ocrLoading.classList.add('hidden');
        }
    }

    // Tag Input Logic
    function handleTagInput(inputElement, tagsArray, renderContainer) {
        inputElement.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                const val = inputElement.value.trim();
                if (val) {
                    const newTags = val.split(',').map(t => t.trim()).filter(t => t && !tagsArray.includes(t));
                    if (newTags.length > 0) {
                        tagsArray.push(...newTags);
                        renderTags(tagsArray, renderContainer);
                        if (inputElement === searchIngredientInput) renderRecipes();
                    }
                    inputElement.value = '';
                }
            }
        });
    }

    handleTagInput(searchIngredientInput, searchTags, searchTagsContainer);
    handleTagInput(formIngredientInput, formIngredientTags, formIngredientTagsContainer);

    function renderTags(tagsArray, container) {
        container.innerHTML = '';
        tagsArray.forEach(tag => {
            const el = document.createElement('span');
            el.className = 'tag';
            el.innerHTML = `${tag} <span class="del" style="cursor:pointer;" title="삭제">❌</span>`;
            el.querySelector('.del').addEventListener('click', () => {
                const index = tagsArray.indexOf(tag);
                if (index > -1) {
                    tagsArray.splice(index, 1);
                    renderTags(tagsArray, container); // 재귀 호출로 다시 렌더링
                    if (tagsArray === searchTags) {
                        renderRecipes(); // 검색 태그가 삭제되면 레시피 다시 필터링
                    }
                }
            });
            container.appendChild(el);
        });
    }

    // Save Recipe
    btnSaveRecipe.addEventListener('click', () => {
        const title = titleInput.value.trim();
        const url = urlInput.value.trim();
        const image = imageInput.value.trim();
        const notes = notesInput.value.trim();

        if (!title) return alert('요리 이름(메뉴명)을 입력해주세요! 🥺');
        if (formIngredientTags.length === 0) return alert('필요한 재료를 하나 이상 적어주세요! 🥕');

        if (editingRecipeId) {
            const idx = recipes.findIndex(r => r.id === editingRecipeId);
            if (idx > -1) {
                recipes[idx].title = title;
                recipes[idx].url = url;
                recipes[idx].image = image;
                recipes[idx].ingredients = [...formIngredientTags];
                recipes[idx].notes = notes;
            }
        } else {
            const newRecipe = {
                id: Date.now().toString(),
                title,
                url,
                image,
                ingredients: [...formIngredientTags],
                notes,
                createdAt: new Date().toISOString()
            };
            recipes.push(newRecipe);
        }

        saveRecipes();
        renderRecipes();
        modal.classList.remove('active');
    });

    function saveRecipes() {
        localStorage.setItem('recipeVault_recipes_v2', JSON.stringify(recipes));
        syncToCloud(recipes); // 로컬에 저장할 때 구글 드라이브에도 동시 백업
    }

    // Global function to delete recipe
    window.deleteRecipe = function(id) {
        if(confirm('이 귀여운 레시피를 정말 지우시겠어요? 🥺')) {
            recipes = recipes.filter(r => r.id !== id);
            saveRecipes();
            renderRecipes();
        }
    };

    // Global function to edit recipe
    window.editRecipe = function(id) {
        const recipe = recipes.find(r => r.id === id);
        if(recipe) {
            editingRecipeId = id;
            titleInput.value = recipe.title || '';
            urlInput.value = recipe.url || '';
            imageInput.value = recipe.image || '';
            notesInput.value = recipe.notes || '';
            updateImagePreview(recipe.image || '');
            
            formIngredientTags.length = 0;
            formIngredientTags.push(...recipe.ingredients);
            renderTags(formIngredientTags, formIngredientTagsContainer);
            
            document.querySelector('#add-recipe-modal h2').innerText = '✏️ 요리 수정하기';
            modal.classList.add('active');
        }
    };

    // Render Recipes
    function renderRecipes() {
        recipeGrid.innerHTML = '';

        // Filter recipes based on search tags
        let filteredRecipes = recipes;
        if (searchTags.length > 0) {
            filteredRecipes = recipes.map(recipe => {
                const matchCount = recipe.ingredients.filter(ing => 
                    searchTags.some(tag => ing.includes(tag) || tag.includes(ing))
                ).length;
                return { ...recipe, matchCount };
            }).filter(r => r.matchCount > 0)
              .sort((a, b) => b.matchCount - a.matchCount);
        } else {
            // 최신순 정렬
            filteredRecipes.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        }

        if (filteredRecipes.length === 0) {
            if(searchTags.length > 0) {
                recipeGrid.innerHTML = `
                    <div class="empty-state">
                        <span class="emoji">🥺</span>
                        <h3>해당 재료로 만들 수 있는 요리가 없어요.</h3>
                        <p>다른 재료를 입력해보세요!</p>
                    </div>
                `;
            } else {
                recipeGrid.innerHTML = `
                    <div class="empty-state">
                        <span class="emoji">🍱</span>
                        <h3>아직 저장된 레시피가 없어요.</h3>
                        <p>'새 레시피 등록' 버튼을 눌러 요리를 기록해봐요!</p>
                    </div>
                `;
            }
            return;
        }

        filteredRecipes.forEach((recipe, index) => {
            const card = document.createElement('div');
            card.className = 'recipe-card';
            card.style.animationDelay = `${index * 0.1}s`;

            const imageHtml = recipe.image 
                ? `<div class="recipe-image" style="background-image: url('${recipe.image}')"></div>`
                : `<div class="recipe-image placeholder">🍳</div>`;
            
            const tagsHtml = recipe.ingredients.map(ing => {
                const isMatch = searchTags.some(t => ing.includes(t) || t.includes(ing));
                return `<span class="tag ${isMatch ? 'match' : ''}">${ing}</span>`;
            }).join('');

            const linkHtml = recipe.url
                ? `<a href="${recipe.url}" target="_blank" class="view-link">🔗 원본 보기</a>`
                : `<span></span>`;

            card.innerHTML = `
                ${imageHtml}
                <div class="recipe-content">
                    <h3 class="recipe-title">${recipe.title}</h3>
                    <div class="recipe-tags">${tagsHtml}</div>
                    <p class="recipe-notes">${recipe.notes || ''}</p>
                    <div class="recipe-footer">
                        ${linkHtml}
                        <div class="action-buttons">
                            <button class="edit-btn" onclick="editRecipe('${recipe.id}')" title="수정">✏️</button>
                            <button class="delete-btn" onclick="deleteRecipe('${recipe.id}')" title="삭제">🗑️</button>
                        </div>
                    </div>
                </div>
            `;

            recipeGrid.appendChild(card);
        });
    }

    // --- [NEW] Naver Search & Preview Logic ---
    const btnSearchRecipe = document.getElementById('btn-search-recipe');
    
    const recipePreviewSection = document.getElementById('recipe-preview-section');
    const recipePreviewContent = document.getElementById('recipe-preview-content');
    const previewLoading = document.getElementById('preview-loading');

    // 검색 버튼 클릭 시 네이버 검색창을 새 창으로 띄우기
    btnSearchRecipe.addEventListener('click', () => {
        const query = titleInput.value.trim();
        if (!query) return alert('검색할 메뉴명을 먼저 입력해주세요! 🍲');
        
        // 네이버 VIEW(블로그) 검색 결과창을 새 창으로 띄움
        const searchUrl = `https://search.naver.com/search.naver?where=view&query=${encodeURIComponent(query + ' 레시피')}`;
        window.open(searchUrl, '_blank');
    });

    // 주소 입력창에 변화가 생기면 자동으로 미리보기 시도
    urlInput.addEventListener('input', () => {
        const url = urlInput.value.trim();
        if (url.startsWith('http')) {
            fetchAndPreview(url);
        }
    });

    // 네이버 블로그 URL을 분석해서 모바일 주소와 postId를 추출하는 헬퍼
    function parseNaverBlogUrl(url) {
        // 형식: blog.naver.com/아이디/포스트번호 또는 m.blog.naver.com/아이디/포스트번호
        const match = url.match(/blog\.naver\.com\/([^\/\?]+)\/(\d+)/);
        if (match) {
            return { blogId: match[1], logNo: match[2] };
        }
        return null;
    }

    async function fetchAndPreview(url) {
        recipePreviewSection.classList.remove('hidden');
        recipePreviewContent.innerHTML = '';
        previewLoading.classList.remove('hidden');
        
        btnFetchUrl.textContent = '✨ 읽어오는 중...';
        btnFetchUrl.disabled = true;

        try {
            let html = '';
            let success = false;

            // ★ 네이버 블로그 전용 처리 ★
            const naverInfo = parseNaverBlogUrl(url);
            if (naverInfo) {
                // 네이버 블로그 API (PostSection) - 실제 본문 JSON을 반환
                const apiUrl = `https://blog.naver.com/PostView.naver?blogId=${naverInfo.blogId}&logNo=${naverInfo.logNo}&redirect=Dlog&widgetTypeCall=true&directAccess=false`;
                // 모바일 URL은 서버사이드 렌더링이라 프록시로 읽을 수 있음
                const mobileUrl = `https://m.blog.naver.com/${naverInfo.blogId}/${naverInfo.logNo}`;
                
                const naverProxies = [
                    `https://api.allorigins.win/raw?url=${encodeURIComponent(mobileUrl)}`,
                    `https://corsproxy.io/?${encodeURIComponent(mobileUrl)}`,
                    `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(mobileUrl)}`,
                    `https://api.allorigins.win/raw?url=${encodeURIComponent(apiUrl)}`,
                    `https://corsproxy.io/?${encodeURIComponent(apiUrl)}`,
                ];

                for (let proxy of naverProxies) {
                    try {
                        const res = await fetch(proxy, { signal: AbortSignal.timeout(8000) });
                        if (res.ok) {
                            const text = await res.text();
                            // 실제 콘텐츠가 있는지 확인 (단순 리다이렉트 페이지 제외)
                            if (text && text.length > 2000 && (text.includes('se-text') || text.includes('postViewArea') || text.includes('se-main-container') || text.includes('본문') || text.includes('재료'))) {
                                html = text;
                                success = true;
                                console.log('✅ Naver proxy success:', proxy);
                                break;
                            }
                        }
                    } catch (e) {
                        console.warn('Naver proxy failed:', proxy, e.message);
                    }
                }
            }

            // 네이버가 아니거나 네이버 전용 프록시 실패 시 일반 프록시 시도
            if (!success) {
                const generalProxies = [
                    `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
                    `https://corsproxy.io/?${encodeURIComponent(url)}`,
                    `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`
                ];
                for (let proxy of generalProxies) {
                    try {
                        const res = await fetch(proxy, { signal: AbortSignal.timeout(8000) });
                        if (res.ok) {
                            html = await res.text();
                            if (html && html.length > 500) {
                                success = true;
                                break;
                            }
                        }
                    } catch (e) {
                        console.warn('General proxy failed:', proxy);
                    }
                }
            }

            if (!success || !html) throw new Error('모든 프록시가 실패했습니다.');

            const parser = new DOMParser();
            const doc = parser.parseFromString(html, 'text/html');
            
            // 1. 메타데이터 추출 (제목, 사진)
            if (!titleInput.value) {
                const title = doc.querySelector('meta[property="og:title"]')?.content || doc.querySelector('title')?.innerText;
                if (title) titleInput.value = title.trim();
            }
            const image = doc.querySelector('meta[property="og:image"]')?.content;
            if (image) {
                imageInput.value = image;
                updateImagePreview(image);
            }

            // 2. 본문 내용 추출 (네이버 블로그 특화 및 일반 대응)
            const mainContainer = doc.querySelector('.se-main-container') || 
                                 doc.querySelector('#postViewArea') || 
                                 doc.querySelector('.article_body') ||
                                 doc.body;
            
            // 불필요 요소 제거
            const junk = mainContainer.querySelectorAll('script, style, iframe, .reply_area, .footer_area');
            junk.forEach(j => j.remove());
            
            const rawText = mainContainer.innerText;
            const lines = rawText.split('\n').filter(l => l.trim().length > 0);
            
            // 3. 본문 항목(Notes) 자동 입력 (사용자 요청 사항)
            if (!notesInput.value || notesInput.value.length < 50) {
                notesInput.value = rawText.substring(0, 1000).trim(); // 최대 1000자까지 우선 입력
            }

            // 4. 미리보기 영역에 클릭 가능한 단축 재료 뿌리기
            recipePreviewContent.innerHTML = lines.map(line => {
                const words = line.split(/\s+/);
                return `<p>${words.map(w => `<span>${w}</span>`).join(' ')}</p>`;
            }).join('');

            // 클릭 이벤트 설정 (재료 자동 추가)
            recipePreviewContent.onclick = (e) => {
                if (e.target.tagName === 'SPAN') {
                    const word = e.target.innerText.replace(/[^가-힣a-zA-Z]/g, '').trim();
                    if (word.length > 1 && !formIngredientTags.includes(word)) {
                        formIngredientTags.push(word);
                        renderTags(formIngredientTags, formIngredientTagsContainer);
                        
                        // 시각적 효과
                        e.target.style.backgroundColor = '#ffecd2';
                        setTimeout(() => e.target.style.backgroundColor = 'transparent', 300);
                    }
                }
            };

            // 5. 휴리스틱 재료 추출 시도 (자동으로 어느 정도 뽑아두기)
            let autoIngredients = new Set();
            lines.forEach(line => {
                if (/[0-9]+(g|ml|스푼|큰술|개|컵)/i.test(line)) {
                    let cleaned = line.replace(/[0-9\.]+(g|ml|스푼|큰술|개|컵|약간)/gi, '').trim();
                    cleaned.split(/,|\s+/).forEach(w => {
                        let pure = w.replace(/[^가-힣a-zA-Z]/g, '').trim();
                        if (pure.length > 1) autoIngredients.add(pure);
                    });
                }
            });
            autoIngredients.forEach(ing => {
                if (!formIngredientTags.includes(ing)) formIngredientTags.push(ing);
            });
            renderTags(formIngredientTags, formIngredientTagsContainer);

        } catch (e) {
            console.error('FetchAndPreview failed:', e);
            recipePreviewContent.innerHTML = `
                <div style="color:#e67e22; padding:10px;">
                    <p>앗! 본문 내용을 직접 읽어오지 못했어요. 🥺</p>
                    <p style="font-size:0.8rem; color:#666;">(네이버 보안 정책이나 네트워크 환경 때문일 수 있습니다.)</p>
                    <p style="font-size:0.9rem; margin-top:10px;">하지만 주소는 입력되었으니, 우측 상단의 <b>마법 지팡이 버튼</b>을 눌러보시거나 직접 입력해 주세요!</p>
                </div>
            `;
        } finally {
            previewLoading.classList.add('hidden');
            btnFetchUrl.textContent = '✨ 재료 & 사진 마법으로 불러오기';
            btnFetchUrl.disabled = false;
        }
    }

    // 마법 지팡이 버튼 클릭 시에도 동일한 fetchAndPreview 실행하도록 통합
    btnFetchUrl.addEventListener('click', () => {
        const url = urlInput.value.trim();
        if (!url) return alert('레시피 주소(URL)를 먼저 입력해주세요! 🔗');
        fetchAndPreview(url);
    });

    function resetForm() {
        titleInput.value = '';
        urlInput.value = '';
        imageInput.value = '';
        notesInput.value = '';
        updateImagePreview('');
        formIngredientTags.length = 0;
        renderTags(formIngredientTags, formIngredientTagsContainer);
        editingRecipeId = null;
        document.querySelector('#add-recipe-modal h2').innerText = '✨ 새 요리 등록하기';
        
        // 미리보기 영역 초기화
        recipePreviewSection.classList.add('hidden');
        recipePreviewContent.innerHTML = '';
    }
});
