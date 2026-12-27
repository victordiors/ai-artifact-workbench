package model

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"
)

// NormalizedImport 是清洗后的导入内容。
type NormalizedImport struct {
	Folders      []Folder
	Details      []ItemDetail
	Skipped      int
	TotalFolders int
	TotalItems   int
}

func asString(v any) (string, bool) {
	switch t := v.(type) {
	case string:
		return t, true
	case json.Number:
		return t.String(), true
	default:
		return "", false
	}
}

func asNumber(v any) (float64, bool) {
	switch t := v.(type) {
	case float64:
		return t, true
	case float32:
		return float64(t), true
	case int:
		return float64(t), true
	case int64:
		return float64(t), true
	case json.Number:
		f, err := t.Float64()
		return f, err == nil
	default:
		return 0, false
	}
}

func asBool(v any) bool {
	switch t := v.(type) {
	case bool:
		return t
	default:
		return false
	}
}

func sanitizeFieldText(v any, fallback string) string {
	if s, ok := asString(v); ok {
		return truncateRunes(s, 2000)
	}
	return fallback
}

// NormalizeImportPayload 按与前端预览一致的规则清洗导入文件。
func NormalizeImportPayload(parsed any) (NormalizedImport, error) {
	if s, ok := parsed.(string); ok {
		var decoded any
		decoder := json.NewDecoder(strings.NewReader(s))
		decoder.UseNumber()
		if err := decoder.Decode(&decoded); err != nil {
			return NormalizedImport{}, fmt.Errorf("导入文件格式不正确：内容不是有效的 JSON，请选择由工作台导出的文件。")
		}
		parsed = decoded
	}
	root, ok := parsed.(map[string]any)
	if !ok {
		return NormalizedImport{}, fmt.Errorf("导入文件格式不正确：文件内容不是有效的数据对象，请选择由工作台导出的文件。")
	}
	versionNum, hasVersion := asNumber(root["version"])
	foldersRaw, foldersOK := root["folders"].([]any)
	itemsRaw, itemsOK := root["items"].([]any)
	if !hasVersion || math.Trunc(versionNum) != 1 || !foldersOK || !itemsOK {
		return NormalizedImport{}, fmt.Errorf("导入文件缺少有效的版本号、目录数组或产物数组，请确认未手工删改文件结构。")
	}

	now := NowMillis()
	folders := make([]Folder, 0, len(foldersRaw))
	skipped := 0
	for _, raw := range foldersRaw {
		f, ok := raw.(map[string]any)
		if !ok {
			skipped++
			continue
		}
		name := strings.TrimSpace(sanitizeFieldText(f["name"], ""))
		if name == "" {
			skipped++
			continue
		}
		id := sanitizeFieldText(f["id"], fmt.Sprintf("import-folder-%d", len(folders)))
		if id == "" {
			id = fmt.Sprintf("import-folder-%d", len(folders))
		}
		var parentID *string
		if s, ok := asString(f["parentId"]); ok && s != "" {
			pid := s
			parentID = &pid
		}
		icon := sanitizeFieldText(f["icon"], "folder")
		if icon == "" {
			icon = "folder"
		}
		iconColor := sanitizeFieldText(f["iconColor"], "#0B7268")
		if iconColor == "" {
			iconColor = "#0B7268"
		}
		sortOrder := len(folders) + 1
		if n, ok := asNumber(f["sortOrder"]); ok {
			sortOrder = int(n)
		}
		createdAt := now
		if n, ok := asNumber(f["createdAt"]); ok {
			createdAt = int64(n)
		}
		folders = append(folders, Folder{
			ID:         id,
			ParentID:   parentID,
			Name:       name,
			Icon:       icon,
			IconColor:  iconColor,
			LinkedPath: sanitizeFieldText(f["linkedPath"], ""),
			SortOrder:  sortOrder,
			CreatedAt:  createdAt,
			UpdatedAt:  now,
		})
	}

	details := make([]ItemDetail, 0, len(itemsRaw))
	for _, raw := range itemsRaw {
		it, ok := raw.(map[string]any)
		if !ok {
			skipped++
			continue
		}
		name := strings.TrimSpace(sanitizeFieldText(it["name"], ""))
		if name == "" {
			skipped++
			continue
		}
		filePath := sanitizeFieldText(it["filePath"], "")
		kindStr, _ := asString(it["kind"])
		if !ContainsString(ValidKinds, kindStr) {
			if cmd, _ := asString(it["command"]); cmd != "" {
				kindStr = KindCommand
			} else {
				kindStr = KindFile
			}
		}
		guessed := "other"
		if filePath != "" {
			guessed = InferSubtypeFromPath(filePath)
		} else if kindStr == KindCommand {
			guessed = "command"
		}
		subtype, _ := asString(it["subtype"])
		if !ContainsString(ValidSubtypes, subtype) {
			subtype = guessed
		}
		iconColor := sanitizeFieldText(it["iconColor"], DefaultColorForSubtype(subtype))
		if iconColor == "" {
			iconColor = DefaultColorForSubtype(subtype)
		}
		var folderID *string
		if s, ok := asString(it["folderId"]); ok && s != "" {
			fid := s
			folderID = &fid
		}
		numericID := int64(90000 + len(details))
		if n, ok := asNumber(it["numericId"]); ok {
			numericID = int64(n)
		}
		description := sanitizeFieldText(it["description"], "")
		if runes := []rune(description); len(runes) > 120 {
			description = string(runes[:120])
		}
		tags := []string{}
		if arr, ok := it["tags"].([]any); ok {
			tags = SanitizeStringArray(arr)
		} else if arr, ok := it["tags"].([]string); ok {
			tags = SanitizeTags(arr)
		}
		delay := 0
		if n, ok := asNumber(it["autoDelaySec"]); ok && n >= 0 && n <= 300 {
			delay = int(math.Round(n))
		}
		runMode, _ := asString(it["runMode"])
		if !ContainsString(ValidRunModes, runMode) {
			runMode = RunModeInApp
		}
		icon := sanitizeFieldText(it["icon"], DefaultIconForSubtype(subtype))
		if icon == "" {
			icon = DefaultIconForSubtype(subtype)
		}
		exists := true
		if b, ok := it["exists"].(bool); ok {
			exists = b
		}
		var lastLaunched *int64
		if n, ok := asNumber(it["lastLaunchedAt"]); ok {
			ll := int64(n)
			lastLaunched = &ll
		}
		launchCount := 0
		if n, ok := asNumber(it["launchCount"]); ok {
			launchCount = int(n)
		}
		createdAt := now
		if n, ok := asNumber(it["createdAt"]); ok {
			createdAt = int64(n)
		}
		sortOrder := len(details) + 1
		if n, ok := asNumber(it["sortOrder"]); ok {
			sortOrder = int(n)
		}
		shell, _ := asString(it["shell"])
		if !ContainsString(ValidShells, shell) {
			shell = ShellCMD
		}
		id := sanitizeFieldText(it["id"], fmt.Sprintf("import-item-%d", len(details)))
		if id == "" {
			id = fmt.Sprintf("import-item-%d", len(details))
		}
		pageURL := ""
		if rawURL, ok := it["pageUrl"].(string); ok {
			if normalized, urlErr := NormalizePageURL(rawURL); urlErr == nil {
				pageURL = normalized
			}
		}
		details = append(details, ItemDetail{
			ID:              id,
			NumericID:       numericID,
			FolderID:        folderID,
			Name:            name,
			Kind:            kindStr,
			Subtype:         subtype,
			FilePath:        filePath,
			WorkDir:         sanitizeFieldText(it["workDir"], ""),
			Description:     description,
			PageURL:         pageURL,
			Tags:            tags,
			Favorite:        asBool(it["favorite"]),
			AutoLaunch:      asBool(it["autoLaunch"]),
			AutoDelaySec:    delay,
			RunMode:         runMode,
			Icon:            icon,
			IconColor:       iconColor,
			Exists:          exists,
			Source:          SourceImport,
			SourceClientKey: "import",
			LastLaunchedAt:  lastLaunched,
			LaunchCount:     launchCount,
			CreatedAt:       createdAt,
			UpdatedAt:       now,
			SortOrder:       sortOrder,
			Command:         sanitizeFieldText(it["command"], ""),
			Shell:           shell,
			Env:             SanitizeEnv(it["env"]),
			LaunchArguments: sanitizeFieldText(it["launchArguments"], ""),
			AllowConcurrent: asBool(it["allowConcurrent"]),
			KeepWindowOpen:  asBool(it["keepWindowOpen"]),
		})
	}

	return NormalizedImport{
		Folders:      folders,
		Details:      details,
		Skipped:      skipped,
		TotalFolders: len(foldersRaw),
		TotalItems:   len(itemsRaw),
	}, nil
}

// ComputeImportPreview 对比当前数据与导入数据，统计新增与更新数量。
func ComputeImportPreview(currentFolders []Folder, currentDetails []ItemDetail, incoming NormalizedImport) ImportPreviewSummary {
	folderIDs := make(map[string]struct{}, len(currentFolders))
	folderNames := make(map[string]struct{}, len(currentFolders))
	for _, f := range currentFolders {
		if f.DeletedAt != nil {
			continue
		}
		folderIDs[f.ID] = struct{}{}
		parent := ""
		if f.ParentID != nil {
			parent = *f.ParentID
		}
		folderNames[parent+"::"+strings.ToLower(f.Name)] = struct{}{}
	}
	addFolders := 0
	for _, f := range incoming.Folders {
		if _, ok := folderIDs[f.ID]; ok {
			continue
		}
		parent := ""
		if f.ParentID != nil {
			parent = *f.ParentID
		}
		if _, ok := folderNames[parent+"::"+strings.ToLower(f.Name)]; ok {
			continue
		}
		addFolders++
	}

	addItems := 0
	updateItems := 0
	for _, item := range incoming.Details {
		matched := false
		for _, c := range currentDetails {
			if c.DeletedAt != nil {
				continue
			}
			if c.ID == item.ID {
				matched = true
				break
			}
			if item.Kind == KindFile && item.FilePath != "" && c.Kind == KindFile && strings.EqualFold(c.FilePath, item.FilePath) {
				matched = true
				break
			}
		}
		if matched {
			updateItems++
		} else {
			addItems++
		}
	}
	return ImportPreviewSummary{
		AddFolders:   addFolders,
		AddItems:     addItems,
		UpdateItems:  updateItems,
		Skipped:      incoming.Skipped,
		TotalFolders: incoming.TotalFolders,
		TotalItems:   incoming.TotalItems,
	}
}

// BuildExportItem 将完整记录转换为导出条目；包含环境变量时敏感值一律掩码。
func BuildExportItem(d ItemDetail, includeEnv bool) ExportItem {
	item := ExportItem{
		ID:              d.ID,
		NumericID:       d.NumericID,
		FolderID:        d.FolderID,
		Name:            d.Name,
		Kind:            d.Kind,
		Subtype:         d.Subtype,
		FilePath:        d.FilePath,
		WorkDir:         d.WorkDir,
		Description:     d.Description,
		PageURL:         d.PageURL,
		Tags:            append([]string{}, d.Tags...),
		Favorite:        d.Favorite,
		AutoLaunch:      d.AutoLaunch,
		AutoDelaySec:    d.AutoDelaySec,
		RunMode:         d.RunMode,
		Icon:            d.Icon,
		IconColor:       d.IconColor,
		Exists:          d.Exists,
		IsRunning:       false,
		Source:          d.Source,
		SourceClientKey: d.SourceClientKey,
		LastLaunchedAt:  d.LastLaunchedAt,
		LaunchCount:     d.LaunchCount,
		CreatedAt:       d.CreatedAt,
		UpdatedAt:       d.UpdatedAt,
		DeletedAt:       nil,
		DeletionBatchID: nil,
		SortOrder:       d.SortOrder,
		Command:         d.Command,
		Shell:           d.Shell,
		LaunchArguments: d.LaunchArguments,
		AllowConcurrent: d.AllowConcurrent,
		KeepWindowOpen:  d.KeepWindowOpen,
	}
	if includeEnv {
		item.Env = MaskEnvRecord(d.Env)
	}
	return item
}
